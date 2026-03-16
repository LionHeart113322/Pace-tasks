import type { PlanTier } from '../types/models';

const VALID_PLAN_TIERS: ReadonlySet<string> = new Set(['free', 'trial', 'pro']);

function parsePlanTierOverride(value: string | undefined): PlanTier | undefined {
  const normalized = (value ?? '').trim().toLowerCase();
  if (!normalized) {
    return undefined;
  }
  return VALID_PLAN_TIERS.has(normalized) ? (normalized as PlanTier) : undefined;
}

const rawPlanTierPreviewOverride = process.env.EXPO_PUBLIC_PLAN_TIER_PREVIEW;

console.log('[DEBUG planTierPreview] raw env value:', JSON.stringify(rawPlanTierPreviewOverride));

export const PLAN_TIER_PREVIEW_OVERRIDE = parsePlanTierOverride(rawPlanTierPreviewOverride);

console.log('[DEBUG planTierPreview] parsed override:', PLAN_TIER_PREVIEW_OVERRIDE);

if (rawPlanTierPreviewOverride && !PLAN_TIER_PREVIEW_OVERRIDE) {
  console.warn(
    `[billing] Ignoring EXPO_PUBLIC_PLAN_TIER_PREVIEW="${rawPlanTierPreviewOverride}". Use one of: free, trial, pro.`
  );
}
