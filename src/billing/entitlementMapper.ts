import type { CustomerInfo, PurchasesEntitlementInfo } from 'react-native-purchases';

import { buildInactiveSnapshot } from './snapshot';
import type { EntitlementSnapshot, EntitlementStatus } from './types';

function normalizePeriodType(periodType: string | undefined): string {
  return (periodType ?? '').trim().toLowerCase();
}

function toISOOrUndefined(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return undefined;
  }
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) {
    return undefined;
  }
  return new Date(timestamp).toISOString();
}

function getEntitlementStatus(entitlement: PurchasesEntitlementInfo): EntitlementStatus {
  const period = normalizePeriodType(entitlement.periodType);
  if (period === 'trial') {
    return 'trial';
  }
  return 'paid';
}

function buildActiveSnapshot(entitlementId: string, entitlement: PurchasesEntitlementInfo): EntitlementSnapshot {
  const status = getEntitlementStatus(entitlement);
  const expiresAtISO = toISOOrUndefined(entitlement.expirationDate);
  const trialEndsAtISO = status === 'trial' ? expiresAtISO : undefined;

  return {
    status,
    isEntitled: true,
    source: 'revenuecat',
    entitlementId,
    productId: entitlement.productIdentifier,
    trialEndsAtISO,
    expiresAtISO,
    willRenew: entitlement.willRenew === true,
    lastSyncedAtISO: new Date().toISOString(),
  };
}

function enrichInactiveSnapshot(
  baseSnapshot: EntitlementSnapshot,
  fallbackEntitlement: PurchasesEntitlementInfo | undefined
): EntitlementSnapshot {
  if (!fallbackEntitlement) {
    return baseSnapshot;
  }

  const period = normalizePeriodType(fallbackEntitlement.periodType);
  const expiresAtISO = toISOOrUndefined(fallbackEntitlement.expirationDate);

  return {
    ...baseSnapshot,
    productId: fallbackEntitlement.productIdentifier || baseSnapshot.productId,
    trialEndsAtISO: period === 'trial' ? expiresAtISO : baseSnapshot.trialEndsAtISO,
    expiresAtISO: expiresAtISO ?? baseSnapshot.expiresAtISO,
  };
}

export function mapCustomerInfoToEntitlementSnapshot(
  customerInfo: CustomerInfo,
  entitlementId: string
): EntitlementSnapshot {
  const activeEntitlement = customerInfo.entitlements.active[entitlementId];
  if (activeEntitlement) {
    return buildActiveSnapshot(entitlementId, activeEntitlement);
  }

  const inactive = buildInactiveSnapshot(entitlementId, 'revenuecat');
  const historicalEntitlement = customerInfo.entitlements.all[entitlementId];
  return enrichInactiveSnapshot(inactive, historicalEntitlement);
}
