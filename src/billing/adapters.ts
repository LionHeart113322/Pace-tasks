import { mapCustomerInfoToEntitlementSnapshot } from './entitlementMapper';
import { buildInactiveSnapshot, buildOffModeSnapshot } from './snapshot';
import { clearSimBillingState, loadSimBillingState, saveSimBillingState } from './stateStore';
import { RevenueCatClient } from './revenueCatClient';
import type { BillingConfig } from './config';
import type { BillingMode, BillingPlan, EntitlementSnapshot } from './types';

type BillingAdapter = {
  syncIdentity: (userId: string | null) => Promise<void>;
  refresh: (userId: string | null) => Promise<EntitlementSnapshot>;
  purchase: (userId: string | null, plan: BillingPlan) => Promise<EntitlementSnapshot>;
  restore: (userId: string | null) => Promise<EntitlementSnapshot>;
  reset: () => Promise<void>;
};

function assertSignedIn(userId: string | null): string {
  if (!userId) {
    throw new Error('Billing requires a signed-in account.');
  }
  return userId;
}

class OffBillingAdapter implements BillingAdapter {
  private readonly config: BillingConfig;

  constructor(config: BillingConfig) {
    this.config = config;
  }

  async syncIdentity(): Promise<void> {}

  async refresh(): Promise<EntitlementSnapshot> {
    return buildOffModeSnapshot(this.config.entitlementId);
  }

  async purchase(): Promise<EntitlementSnapshot> {
    return buildOffModeSnapshot(this.config.entitlementId);
  }

  async restore(): Promise<EntitlementSnapshot> {
    return buildOffModeSnapshot(this.config.entitlementId);
  }

  async reset(): Promise<void> {}
}

class SimBillingAdapter implements BillingAdapter {
  private readonly config: BillingConfig;

  constructor(config: BillingConfig) {
    this.config = config;
  }

  private async getSnapshotFromSimState(userId: string | null): Promise<EntitlementSnapshot> {
    if (!userId) {
      return buildInactiveSnapshot(this.config.entitlementId, 'sim_mode');
    }

    const state = await loadSimBillingState();
    if (!state) {
      return buildInactiveSnapshot(this.config.entitlementId, 'sim_mode');
    }

    return {
      status: state.status,
      isEntitled: state.status === 'trial' || state.status === 'paid',
      source: 'sim_mode',
      entitlementId: this.config.entitlementId,
      productId: state.productId,
      trialEndsAtISO: state.trialEndsAtISO,
      expiresAtISO: state.expiresAtISO,
      willRenew: state.willRenew,
      lastSyncedAtISO: new Date().toISOString(),
    };
  }

  async syncIdentity(userId: string | null): Promise<void> {
    if (!userId) {
      await clearSimBillingState();
    }
  }

  async refresh(userId: string | null): Promise<EntitlementSnapshot> {
    return this.getSnapshotFromSimState(userId);
  }

  async purchase(userId: string | null, plan: BillingPlan): Promise<EntitlementSnapshot> {
    assertSignedIn(userId);

    const existing = await loadSimBillingState();
    const now = Date.now();
    const trialEndsAtISO = new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
    const productId = plan === 'monthly' ? this.config.productIds.monthly : this.config.productIds.annual;

    const nextStatus = existing?.status === 'trial' ? 'paid' : existing?.status === 'paid' ? 'paid' : 'trial';
    await saveSimBillingState({
      status: nextStatus,
      plan,
      productId,
      trialEndsAtISO: nextStatus === 'trial' ? trialEndsAtISO : undefined,
      expiresAtISO: undefined,
      willRenew: true,
    });

    return this.getSnapshotFromSimState(userId);
  }

  async restore(userId: string | null): Promise<EntitlementSnapshot> {
    assertSignedIn(userId);
    return this.getSnapshotFromSimState(userId);
  }

  async reset(): Promise<void> {
    await clearSimBillingState();
  }
}

class LiveBillingAdapter implements BillingAdapter {
  private readonly config: BillingConfig;
  private readonly client: RevenueCatClient;

  constructor(config: BillingConfig) {
    this.config = config;
    this.client = new RevenueCatClient(config);
  }

  async syncIdentity(userId: string | null): Promise<void> {
    await this.client.syncIdentity(userId);
  }

  async refresh(userId: string | null): Promise<EntitlementSnapshot> {
    if (!userId) {
      return buildInactiveSnapshot(this.config.entitlementId, 'revenuecat');
    }

    const customerInfo = await this.client.getCustomerInfo();
    return mapCustomerInfoToEntitlementSnapshot(customerInfo, this.config.entitlementId);
  }

  async purchase(userId: string | null, plan: BillingPlan): Promise<EntitlementSnapshot> {
    assertSignedIn(userId);
    const customerInfo = await this.client.purchasePlan(plan);
    return mapCustomerInfoToEntitlementSnapshot(customerInfo, this.config.entitlementId);
  }

  async restore(userId: string | null): Promise<EntitlementSnapshot> {
    assertSignedIn(userId);
    const customerInfo = await this.client.restorePurchases();
    return mapCustomerInfoToEntitlementSnapshot(customerInfo, this.config.entitlementId);
  }

  async reset(): Promise<void> {}
}

export function createBillingAdapter(mode: BillingMode, config: BillingConfig): BillingAdapter {
  if (mode === 'OFF') {
    return new OffBillingAdapter(config);
  }
  if (mode === 'SIM') {
    return new SimBillingAdapter(config);
  }
  return new LiveBillingAdapter(config);
}
