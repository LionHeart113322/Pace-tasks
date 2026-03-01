import type { EntitlementSnapshot, EntitlementSource } from './types';

function isValidISODate(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  return !Number.isNaN(new Date(value).getTime());
}

function nowISO(): string {
  return new Date().toISOString();
}

export function buildInactiveSnapshot(
  entitlementId: string,
  source: EntitlementSource = 'revenuecat'
): EntitlementSnapshot {
  return {
    status: 'inactive',
    isEntitled: false,
    source,
    entitlementId,
    willRenew: false,
    lastSyncedAtISO: nowISO(),
  };
}

export function buildOffModeSnapshot(entitlementId: string): EntitlementSnapshot {
  return {
    status: 'paid',
    isEntitled: true,
    source: 'off_mode',
    entitlementId,
    willRenew: false,
    lastSyncedAtISO: nowISO(),
  };
}

export function applySnapshotExpiry(snapshot: EntitlementSnapshot, nowMs: number = Date.now()): EntitlementSnapshot {
  const expiredTrial =
    snapshot.status === 'trial' &&
    isValidISODate(snapshot.trialEndsAtISO) &&
    new Date(snapshot.trialEndsAtISO as string).getTime() <= nowMs;

  const expiredEntitlement =
    snapshot.isEntitled &&
    isValidISODate(snapshot.expiresAtISO) &&
    new Date(snapshot.expiresAtISO as string).getTime() <= nowMs;

  if (!expiredTrial && !expiredEntitlement) {
    return snapshot;
  }

  return {
    ...snapshot,
    status: 'inactive',
    isEntitled: false,
    willRenew: false,
    lastSyncedAtISO: nowISO(),
  };
}
