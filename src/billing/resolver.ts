import type { BillingConfig } from './config';
import { resolveDeveloperBypassSnapshot } from './devBypass';
import { buildOffModeSnapshot } from './snapshot';
import type { EntitlementSnapshot } from './types';

type ResolveEntitlementSnapshotInput = {
  config: BillingConfig;
  email: string | null;
  baseSnapshot: EntitlementSnapshot;
};

export function resolveEntitlementSnapshot(input: ResolveEntitlementSnapshotInput): EntitlementSnapshot {
  const bypass = resolveDeveloperBypassSnapshot(input.config, input.email);
  if (bypass) {
    return bypass;
  }

  if (input.config.mode === 'OFF') {
    return buildOffModeSnapshot(input.config.entitlementId);
  }

  return input.baseSnapshot;
}
