import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { trackEvent } from '../services/analytics';
import { createBillingAdapter } from './adapters';
import { getBillingConfig, type BillingConfig } from './config';
import { isPurchaseCancelledError } from './revenueCatClient';
import { resolveEntitlementSnapshot } from './resolver';
import { applySnapshotExpiry, buildInactiveSnapshot, buildOffModeSnapshot } from './snapshot';
import {
  clearBillingSnapshotCache,
  loadBillingSnapshotCache,
  saveBillingSnapshotCache,
} from './stateStore';
import type { BillingContextValue, BillingPlan, EntitlementSnapshot } from './types';

const BillingContext = createContext<BillingContextValue | null>(null);

function buildFallbackConfig(): BillingConfig {
  return {
    mode: 'OFF',
    entitlementId: 'pro',
    productIds: {
      monthly: '',
      annual: '',
    },
    revenueCatKeys: {
      ios: '',
      android: '',
    },
    developerBypassEnabled: false,
    developerBypassEmails: [],
  };
}

function getSafeBillingConfig(): BillingConfig {
  try {
    return getBillingConfig();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown billing config error';
    console.error(`[billing] Falling back to OFF mode due to config error: ${message}`);
    return buildFallbackConfig();
  }
}

function getDefaultSnapshot(config: BillingConfig): EntitlementSnapshot {
  return config.mode === 'OFF'
    ? buildOffModeSnapshot(config.entitlementId)
    : buildInactiveSnapshot(config.entitlementId, config.mode === 'SIM' ? 'sim_mode' : 'revenuecat');
}

function normalizeIdentityEmail(email: string | null): string | null {
  return email?.trim().toLowerCase() || null;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0 ? error.message.trim() : 'Billing action failed.';
}

export function BillingProvider({ children }: { children: React.ReactNode }) {
  const config = useMemo(() => getSafeBillingConfig(), []);
  const adapter = useMemo(() => createBillingAdapter(config.mode, config), [config]);

  const [snapshot, setSnapshot] = useState<EntitlementSnapshot>(() => getDefaultSnapshot(config));
  const [isHydrated, setIsHydrated] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [lastError, setLastError] = useState<string | undefined>(undefined);

  const identityRef = useRef<{ userId: string | null; email: string | null }>({
    userId: null,
    email: null,
  });
  const snapshotRef = useRef(snapshot);
  const refreshInFlightRef = useRef<Promise<EntitlementSnapshot> | null>(null);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  const persistSnapshot = useCallback(async (nextSnapshot: EntitlementSnapshot): Promise<EntitlementSnapshot> => {
    const normalized = applySnapshotExpiry(nextSnapshot);
    setSnapshot(normalized);
    snapshotRef.current = normalized;
    try {
      await saveBillingSnapshotCache(normalized, identityRef.current.userId);
    } catch {
      // Keep billing state operational even when local cache write fails.
    }
    return normalized;
  }, []);

  const refreshEntitlements = useCallback(async (): Promise<EntitlementSnapshot> => {
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const refreshTask = (async () => {
      setIsRefreshing(true);
      trackEvent('billing_refresh_started', {
        mode: config.mode,
      });

      try {
        const baseSnapshot = await adapter.refresh(identityRef.current.userId);
        const resolved = resolveEntitlementSnapshot({
          config,
          email: identityRef.current.email,
          baseSnapshot,
        });
        const persisted = await persistSnapshot(resolved);
        setLastError(undefined);

        trackEvent('billing_refresh_succeeded', {
          mode: config.mode,
          status: persisted.status,
          source: persisted.source,
        });
        return persisted;
      } catch (error) {
        const message = getErrorMessage(error);
        setLastError(message);
        trackEvent('billing_refresh_failed', {
          mode: config.mode,
          error: message,
        });

        const cached = await loadBillingSnapshotCache(identityRef.current.userId).catch(() => undefined);
        const fallbackBase = cached ?? snapshotRef.current;
        const resolved = resolveEntitlementSnapshot({
          config,
          email: identityRef.current.email,
          baseSnapshot: fallbackBase,
        });
        const fallback = applySnapshotExpiry(resolved);
        setSnapshot(fallback);
        snapshotRef.current = fallback;
        return fallback;
      } finally {
        setIsRefreshing(false);
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = refreshTask;
    return refreshTask;
  }, [adapter, config, persistSnapshot]);

  const purchasePlan = useCallback(
    async (plan: BillingPlan): Promise<EntitlementSnapshot> => {
      setIsPurchasing(true);
      trackEvent('billing_purchase_started', {
        mode: config.mode,
        plan,
      });

      try {
        const baseSnapshot = await adapter.purchase(identityRef.current.userId, plan);
        const resolved = resolveEntitlementSnapshot({
          config,
          email: identityRef.current.email,
          baseSnapshot,
        });
        const persisted = await persistSnapshot(resolved);
        setLastError(undefined);

        trackEvent('billing_purchase_succeeded', {
          mode: config.mode,
          plan,
          status: persisted.status,
          source: persisted.source,
        });
        return persisted;
      } catch (error) {
        const message = getErrorMessage(error);
        const cancelled = isPurchaseCancelledError(error);
        if (cancelled) {
          trackEvent('billing_purchase_cancelled', {
            mode: config.mode,
            plan,
          });
        } else {
          setLastError(message);
          trackEvent('billing_purchase_failed', {
            mode: config.mode,
            plan,
            error: message,
          });
        }
        throw error;
      } finally {
        setIsPurchasing(false);
      }
    },
    [adapter, config, persistSnapshot]
  );

  const restorePurchases = useCallback(async (): Promise<EntitlementSnapshot> => {
    setIsRestoring(true);
    trackEvent('billing_restore_started', {
      mode: config.mode,
    });

    try {
      await adapter.syncIdentity(identityRef.current.userId);

      const previousSnapshot = snapshotRef.current;
      const baseSnapshot = await adapter.restore(identityRef.current.userId);
      const resolved = resolveEntitlementSnapshot({
        config,
        email: identityRef.current.email,
        baseSnapshot,
      });
      const persisted = await persistSnapshot(resolved);

      if (previousSnapshot.isEntitled && !persisted.isEntitled) {
        trackEvent('billing_restore_failed', {
          mode: config.mode,
          reason: 'restore_mismatch_no_active_entitlement',
        });
        await clearBillingSnapshotCache().catch(() => undefined);
        await saveBillingSnapshotCache(persisted, identityRef.current.userId).catch(() => undefined);
      }

      setLastError(undefined);
      trackEvent('billing_restore_succeeded', {
        mode: config.mode,
        status: persisted.status,
        source: persisted.source,
      });
      return persisted;
    } catch (error) {
      const message = getErrorMessage(error);
      setLastError(message);
      trackEvent('billing_restore_failed', {
        mode: config.mode,
        reason: message,
      });
      throw error;
    } finally {
      setIsRestoring(false);
    }
  }, [adapter, config, persistSnapshot]);

  const syncBillingIdentity = useCallback(
    async (userId: string | null, email: string | null): Promise<void> => {
      const normalizedEmail = normalizeIdentityEmail(email);
      const previousIdentity = identityRef.current;
      const previousUserId = previousIdentity.userId;
      const userChanged = previousUserId !== userId;
      const emailChanged = previousIdentity.email !== normalizedEmail;

      if (!userChanged && !emailChanged) {
        return;
      }

      identityRef.current = {
        userId,
        email: normalizedEmail,
      };

      if (userChanged) {
        const shouldClearPersistedState = Boolean(previousUserId) && previousUserId !== userId;

        const resetSnapshot = resolveEntitlementSnapshot({
          config,
          email: normalizedEmail,
          baseSnapshot: getDefaultSnapshot(config),
        });
        const normalizedReset = applySnapshotExpiry(resetSnapshot);
        setSnapshot(normalizedReset);
        snapshotRef.current = normalizedReset;
        if (shouldClearPersistedState) {
          await clearBillingSnapshotCache().catch(() => undefined);
        }
        if (previousUserId && previousUserId !== userId) {
          await adapter.reset().catch(() => undefined);
        }
      }

      try {
        await adapter.syncIdentity(userId);
      } catch (error) {
        const message = getErrorMessage(error);
        setLastError(message);
      }

      if (!userId) {
        return;
      }

      const cachedForUser = await loadBillingSnapshotCache(userId).catch(() => undefined);
      if (cachedForUser) {
        const resolvedCached = resolveEntitlementSnapshot({
          config,
          email: normalizedEmail,
          baseSnapshot: cachedForUser,
        });
        const normalizedCached = applySnapshotExpiry(resolvedCached);
        setSnapshot(normalizedCached);
        snapshotRef.current = normalizedCached;
      }

      await refreshEntitlements();
    },
    [adapter, config, refreshEntitlements]
  );

  useEffect(() => {
    let isMounted = true;

    void (async () => {
      const baseSnapshot = getDefaultSnapshot(config);
      const resolved = resolveEntitlementSnapshot({
        config,
        email: identityRef.current.email,
        baseSnapshot,
      });
      const normalized = applySnapshotExpiry(resolved);

      if (!isMounted) {
        return;
      }

      setSnapshot(normalized);
      snapshotRef.current = normalized;
      setIsHydrated(true);
    })();

    return () => {
      isMounted = false;
    };
  }, [config]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        return;
      }
      if (!identityRef.current.userId) {
        return;
      }
      void refreshEntitlements();
    });

    return () => {
      subscription.remove();
    };
  }, [refreshEntitlements]);

  const value = useMemo<BillingContextValue>(
    () => ({
      mode: config.mode,
      snapshot,
      isHydrated,
      isRefreshing,
      isPurchasing,
      isRestoring,
      lastError,
      refreshEntitlements,
      purchasePlan,
      restorePurchases,
      syncBillingIdentity,
    }),
    [
      config.mode,
      isHydrated,
      isPurchasing,
      isRefreshing,
      isRestoring,
      lastError,
      purchasePlan,
      refreshEntitlements,
      restorePurchases,
      snapshot,
      syncBillingIdentity,
    ]
  );

  return <BillingContext.Provider value={value}>{children}</BillingContext.Provider>;
}

export function useBilling(): BillingContextValue {
  const context = useContext(BillingContext);
  if (!context) {
    throw new Error('useBilling must be used inside BillingProvider');
  }
  return context;
}
