import { Platform } from 'react-native';
import Purchases, {
  LOG_LEVEL,
  PURCHASES_ERROR_CODE,
  type CustomerInfo,
  type PurchasesOfferings,
  type PurchasesPackage,
  type PurchasesStoreProduct,
} from 'react-native-purchases';

import { getRevenueCatApiKeyForPlatform, type BillingConfig } from './config';
import type { BillingPlan } from './types';

type PurchaseTarget = { type: 'package'; value: PurchasesPackage } | { type: 'product'; value: PurchasesStoreProduct };

let configuredApiKey: string | null = null;

function isValidCustomerInfo(value: unknown): value is CustomerInfo {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return 'entitlements' in (value as Record<string, unknown>);
}

function unwrapCustomerInfo(value: unknown): CustomerInfo {
  if (isValidCustomerInfo(value)) {
    return value;
  }

  if (value && typeof value === 'object' && 'customerInfo' in value) {
    const nested = (value as { customerInfo?: unknown }).customerInfo;
    if (isValidCustomerInfo(nested)) {
      return nested;
    }
  }

  throw new Error('Billing provider returned an invalid customer payload.');
}

function getProductIdForPlan(config: BillingConfig, plan: BillingPlan): string {
  return plan === 'monthly' ? config.productIds.monthly : config.productIds.annual;
}

function findPackageInOfferings(offerings: PurchasesOfferings, productId: string): PurchasesPackage | undefined {
  const currentMatch = offerings.current?.availablePackages.find((item) => item.product.identifier === productId);
  if (currentMatch) {
    return currentMatch;
  }

  const allOfferings = Object.values(offerings.all ?? {});
  for (const offering of allOfferings) {
    const match = offering.availablePackages.find((item) => item.product.identifier === productId);
    if (match) {
      return match;
    }
  }

  return undefined;
}

export function isPurchaseCancelledError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const typed = error as {
    code?: string;
    userCancelled?: boolean | null;
  };
  if (typed.userCancelled === true) {
    return true;
  }
  return typed.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR;
}

export class RevenueCatClient {
  private readonly config: BillingConfig;

  constructor(config: BillingConfig) {
    this.config = config;
  }

  ensureConfigured(): void {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') {
      throw new Error(`RevenueCat is unsupported on platform "${Platform.OS}".`);
    }

    const apiKey = getRevenueCatApiKeyForPlatform(this.config);
    if (!apiKey) {
      throw new Error(`RevenueCat API key is missing for platform "${Platform.OS}".`);
    }

    if (configuredApiKey === apiKey) {
      return;
    }

    Purchases.configure({
      apiKey,
    });
    void Purchases.setLogLevel(__DEV__ ? LOG_LEVEL.DEBUG : LOG_LEVEL.INFO);
    configuredApiKey = apiKey;
  }

  async syncIdentity(userId: string | null): Promise<void> {
    this.ensureConfigured();
    if (!userId) {
      await Purchases.logOut();
      return;
    }

    await Purchases.logIn(userId);
  }

  async getCustomerInfo(): Promise<CustomerInfo> {
    this.ensureConfigured();
    return Purchases.getCustomerInfo();
  }

  async getOfferings(): Promise<PurchasesOfferings> {
    this.ensureConfigured();
    return Purchases.getOfferings();
  }

  private async resolvePurchaseTarget(plan: BillingPlan): Promise<PurchaseTarget> {
    const productId = getProductIdForPlan(this.config, plan);
    if (!productId) {
      throw new Error(`Missing product ID for "${plan}" plan.`);
    }

    const offerings = await this.getOfferings();
    const packageMatch = findPackageInOfferings(offerings, productId);
    if (packageMatch) {
      return {
        type: 'package',
        value: packageMatch,
      };
    }

    const products = await Purchases.getProducts([productId], Purchases.PRODUCT_CATEGORY.SUBSCRIPTION);
    if (products.length > 0) {
      return {
        type: 'product',
        value: products[0],
      };
    }

    throw new Error(`Unable to locate store product "${productId}" in RevenueCat offerings.`);
  }

  async purchasePlan(plan: BillingPlan): Promise<CustomerInfo> {
    this.ensureConfigured();

    const target = await this.resolvePurchaseTarget(plan);
    const purchaseResult =
      target.type === 'package'
        ? await Purchases.purchasePackage(target.value)
        : await Purchases.purchaseStoreProduct(target.value);

    return unwrapCustomerInfo(purchaseResult);
  }

  async restorePurchases(): Promise<CustomerInfo> {
    this.ensureConfigured();
    return Purchases.restorePurchases();
  }
}
