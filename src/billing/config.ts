import { Platform } from 'react-native';

import type { BillingMode } from './types';

type RevenueCatKeys = {
  ios: string;
  android: string;
};

export type BillingConfig = {
  mode: BillingMode;
  entitlementId: string;
  productIds: {
    monthly: string;
    annual: string;
  };
  revenueCatKeys: RevenueCatKeys;
  developerBypassEnabled: boolean;
  developerBypassEmails: string[];
};

const DEFAULT_ENTITLEMENT_ID = 'pro';
const DEFAULT_MODE: BillingMode = 'OFF';

let cachedBillingConfig: BillingConfig | null = null;

function parseBoolean(value: string | undefined): boolean {
  const normalized = (value ?? '').trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

function parseBillingMode(value: string | undefined): BillingMode {
  const normalized = (value ?? '').trim().toUpperCase();
  if (normalized === 'OFF' || normalized === 'SIM' || normalized === 'LIVE') {
    return normalized;
  }
  return DEFAULT_MODE;
}

function parseCommaSeparatedEmails(value: string | undefined): string[] {
  if (!value) {
    return [];
  }
  return value
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
}

function assertLiveConfig(config: BillingConfig): void {
  const missing: string[] = [];

  if (!config.revenueCatKeys.ios) {
    missing.push('EXPO_PUBLIC_REVENUECAT_IOS_API_KEY');
  }
  if (!config.revenueCatKeys.android) {
    missing.push('EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY');
  }
  if (!config.entitlementId) {
    missing.push('EXPO_PUBLIC_RC_ENTITLEMENT_ID');
  }
  if (!config.productIds.monthly) {
    missing.push('EXPO_PUBLIC_RC_PRODUCT_MONTHLY_ID');
  }
  if (!config.productIds.annual) {
    missing.push('EXPO_PUBLIC_RC_PRODUCT_ANNUAL_ID');
  }

  if (missing.length === 0) {
    return;
  }

  const reason = `LIVE billing mode is missing required env vars: ${missing.join(', ')}`;
  console.error(`[billing] ${reason}`);
  throw new Error(reason);
}

export function getRevenueCatApiKeyForPlatform(config: BillingConfig): string {
  if (Platform.OS === 'ios') {
    return config.revenueCatKeys.ios;
  }
  if (Platform.OS === 'android') {
    return config.revenueCatKeys.android;
  }
  return '';
}

export function getBillingConfig(): BillingConfig {
  if (cachedBillingConfig) {
    return cachedBillingConfig;
  }

  const requestedMode = parseBillingMode(process.env.EXPO_PUBLIC_BILLING_MODE);
  const mode: BillingMode = Platform.OS === 'web' ? 'OFF' : requestedMode;

  if (requestedMode !== mode) {
    console.warn(`[billing] "${requestedMode}" mode is not supported on ${Platform.OS}; forcing OFF mode.`);
  }

  const config: BillingConfig = {
    mode,
    entitlementId: (process.env.EXPO_PUBLIC_RC_ENTITLEMENT_ID ?? '').trim() || DEFAULT_ENTITLEMENT_ID,
    productIds: {
      monthly: (process.env.EXPO_PUBLIC_RC_PRODUCT_MONTHLY_ID ?? '').trim(),
      annual: (process.env.EXPO_PUBLIC_RC_PRODUCT_ANNUAL_ID ?? '').trim(),
    },
    revenueCatKeys: {
      ios: (process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY ?? '').trim(),
      android: (process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY ?? '').trim(),
    },
    developerBypassEnabled: parseBoolean(process.env.EXPO_PUBLIC_DEV_BYPASS_ENABLED),
    developerBypassEmails: parseCommaSeparatedEmails(process.env.EXPO_PUBLIC_DEV_BYPASS_EMAILS),
  };

  if (config.mode === 'LIVE') {
    assertLiveConfig(config);
  }

  cachedBillingConfig = config;
  return config;
}
