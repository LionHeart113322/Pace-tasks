import type { BillingConfig } from './config';
import type { EntitlementSnapshot } from './types';

function nowISO(): string {
  return new Date().toISOString();
}

function normalizeEmail(value: string | null): string {
  return (value ?? '').trim().toLowerCase();
}

export function resolveDeveloperBypassSnapshot(
  config: BillingConfig,
  email: string | null
): EntitlementSnapshot | undefined {
  if (!config.developerBypassEnabled) {
    return undefined;
  }

  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    return undefined;
  }

  if (!config.developerBypassEmails.includes(normalizedEmail)) {
    return undefined;
  }

  return {
    status: 'paid',
    isEntitled: true,
    source: 'dev_bypass',
    entitlementId: config.entitlementId,
    productId: 'dev-bypass',
    willRenew: false,
    lastSyncedAtISO: nowISO(),
  };
}
