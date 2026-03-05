function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function parseBoolean(value: unknown): boolean | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }
  return undefined;
}

export function getReleaseConfigIssues(): string[] {
  if (__DEV__) {
    return [];
  }

  const issues: string[] = [];

  const planTierPreview = cleanText(process.env.EXPO_PUBLIC_PLAN_TIER_PREVIEW);
  const devBypassEnabled = parseBoolean(process.env.EXPO_PUBLIC_DEV_BYPASS_ENABLED);
  const devBypassEmails = cleanText(process.env.EXPO_PUBLIC_DEV_BYPASS_EMAILS);
  const privacyPolicyUrl = cleanText(process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL);
  const termsUrl = cleanText(process.env.EXPO_PUBLIC_TERMS_URL);
  const supportUrl = cleanText(process.env.EXPO_PUBLIC_SUPPORT_URL);

  if (planTierPreview) {
    issues.push('EXPO_PUBLIC_PLAN_TIER_PREVIEW must be empty in release builds.');
  }
  if (devBypassEnabled === true) {
    issues.push('EXPO_PUBLIC_DEV_BYPASS_ENABLED must be false in release builds.');
  }
  if (devBypassEmails) {
    issues.push('EXPO_PUBLIC_DEV_BYPASS_EMAILS must be empty in release builds.');
  }
  if (!privacyPolicyUrl) {
    issues.push('EXPO_PUBLIC_PRIVACY_POLICY_URL is required for release builds.');
  }
  if (!termsUrl) {
    issues.push('EXPO_PUBLIC_TERMS_URL is required for release builds.');
  }
  if (!supportUrl) {
    issues.push('EXPO_PUBLIC_SUPPORT_URL is required for release builds.');
  }

  const requireAuthForAi = parseBoolean(process.env.EXPO_PUBLIC_REQUIRE_AUTH_FOR_AI);
  const allowAnonAi = parseBoolean(process.env.EXPO_PUBLIC_ALLOW_ANON_AI);
  const allowAiWithoutEntitlement = parseBoolean(process.env.EXPO_PUBLIC_ALLOW_AI_WITHOUT_ENTITLEMENT);

  if (requireAuthForAi === false) {
    issues.push('EXPO_PUBLIC_REQUIRE_AUTH_FOR_AI must not be false in release builds.');
  }
  if (allowAnonAi === true) {
    issues.push('EXPO_PUBLIC_ALLOW_ANON_AI must not be true in release builds.');
  }
  if (allowAiWithoutEntitlement === true) {
    issues.push('EXPO_PUBLIC_ALLOW_AI_WITHOUT_ENTITLEMENT must not be true in release builds.');
  }

  return issues;
}

export function assertReleaseConfig(): void {
  const issues = getReleaseConfigIssues();
  if (issues.length === 0) {
    return;
  }

  // Log warnings instead of crashing so on-device testing is possible.
  console.warn(`Release config validation issues:\n${issues.map((issue) => `- ${issue}`).join('\n')}`);
}
