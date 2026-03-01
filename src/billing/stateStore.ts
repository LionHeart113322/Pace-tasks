import AsyncStorage from '@react-native-async-storage/async-storage';

import { applySnapshotExpiry } from './snapshot';
import type { BillingPlan, EntitlementSnapshot, EntitlementStatus } from './types';

const BILLING_STATE_KEY = 'checkin-billing-state-v1';
const BILLING_SIM_STATE_KEY = 'checkin-billing-sim-state-v1';

type BillingStatePayload = {
  userId: string | null;
  snapshot: EntitlementSnapshot;
  updatedAtISO: string;
};

type BillingSimState = {
  status: EntitlementStatus;
  plan?: BillingPlan;
  productId?: string;
  trialEndsAtISO?: string;
  expiresAtISO?: string;
  willRenew: boolean;
};

function isISODate(value: unknown): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return false;
  }
  return !Number.isNaN(new Date(value).getTime());
}

function sanitizeStatus(value: unknown): EntitlementStatus {
  if (value === 'trial' || value === 'paid' || value === 'inactive') {
    return value;
  }
  return 'inactive';
}

function sanitizePlan(value: unknown): BillingPlan | undefined {
  if (value === 'monthly' || value === 'annual') {
    return value;
  }
  return undefined;
}

function sanitizeSnapshot(value: unknown): EntitlementSnapshot | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const raw = value as Partial<EntitlementSnapshot>;
  if (typeof raw.entitlementId !== 'string' || raw.entitlementId.trim().length === 0) {
    return undefined;
  }

  const source =
    raw.source === 'off_mode' || raw.source === 'sim_mode' || raw.source === 'revenuecat' || raw.source === 'dev_bypass'
      ? raw.source
      : 'revenuecat';

  const next: EntitlementSnapshot = {
    status: sanitizeStatus(raw.status),
    isEntitled: raw.isEntitled === true,
    source,
    entitlementId: raw.entitlementId,
    productId: typeof raw.productId === 'string' ? raw.productId : undefined,
    trialEndsAtISO: isISODate(raw.trialEndsAtISO) ? raw.trialEndsAtISO : undefined,
    expiresAtISO: isISODate(raw.expiresAtISO) ? raw.expiresAtISO : undefined,
    willRenew: raw.willRenew === true,
    lastSyncedAtISO: isISODate(raw.lastSyncedAtISO) ? raw.lastSyncedAtISO : new Date().toISOString(),
  };

  return applySnapshotExpiry(next);
}

function sanitizeSimState(value: unknown): BillingSimState | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  const raw = value as Partial<BillingSimState>;
  return {
    status: sanitizeStatus(raw.status),
    plan: sanitizePlan(raw.plan),
    productId: typeof raw.productId === 'string' ? raw.productId : undefined,
    trialEndsAtISO: isISODate(raw.trialEndsAtISO) ? raw.trialEndsAtISO : undefined,
    expiresAtISO: isISODate(raw.expiresAtISO) ? raw.expiresAtISO : undefined,
    willRenew: raw.willRenew === true,
  };
}

export async function loadBillingSnapshotCache(expectedUserId: string | null): Promise<EntitlementSnapshot | undefined> {
  const raw = await AsyncStorage.getItem(BILLING_STATE_KEY);
  if (!raw) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<BillingStatePayload>;
    if ((parsed.userId ?? null) !== expectedUserId) {
      return undefined;
    }
    return sanitizeSnapshot(parsed.snapshot);
  } catch {
    return undefined;
  }
}

export async function saveBillingSnapshotCache(snapshot: EntitlementSnapshot, userId: string | null): Promise<void> {
  const payload: BillingStatePayload = {
    userId,
    snapshot,
    updatedAtISO: new Date().toISOString(),
  };
  await AsyncStorage.setItem(BILLING_STATE_KEY, JSON.stringify(payload));
}

export async function clearBillingSnapshotCache(): Promise<void> {
  await AsyncStorage.removeItem(BILLING_STATE_KEY);
}

export async function loadSimBillingState(): Promise<BillingSimState | undefined> {
  const raw = await AsyncStorage.getItem(BILLING_SIM_STATE_KEY);
  if (!raw) {
    return undefined;
  }

  try {
    return sanitizeSimState(JSON.parse(raw) as unknown);
  } catch {
    return undefined;
  }
}

export async function saveSimBillingState(state: BillingSimState): Promise<void> {
  await AsyncStorage.setItem(BILLING_SIM_STATE_KEY, JSON.stringify(state));
}

export async function clearSimBillingState(): Promise<void> {
  await AsyncStorage.removeItem(BILLING_SIM_STATE_KEY);
}
