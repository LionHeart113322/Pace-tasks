export type BillingMode = 'OFF' | 'SIM' | 'LIVE';

export type BillingPlan = 'monthly' | 'annual';

export type EntitlementStatus = 'inactive' | 'trial' | 'paid';

export type EntitlementSource = 'off_mode' | 'sim_mode' | 'revenuecat' | 'dev_bypass';

export type EntitlementSnapshot = {
  status: EntitlementStatus;
  isEntitled: boolean;
  source: EntitlementSource;
  entitlementId: string;
  productId?: string;
  trialEndsAtISO?: string;
  expiresAtISO?: string;
  willRenew: boolean;
  lastSyncedAtISO: string;
};

export type BillingContextValue = {
  mode: BillingMode;
  snapshot: EntitlementSnapshot;
  isHydrated: boolean;
  isRefreshing: boolean;
  isPurchasing: boolean;
  isRestoring: boolean;
  lastError?: string;
  refreshEntitlements: () => Promise<EntitlementSnapshot>;
  purchasePlan: (plan: BillingPlan) => Promise<EntitlementSnapshot>;
  restorePurchases: () => Promise<EntitlementSnapshot>;
  syncBillingIdentity: (userId: string | null, email: string | null) => Promise<void>;
};
