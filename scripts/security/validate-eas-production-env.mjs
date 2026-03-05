const requiredVariables = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
  'EXPO_PUBLIC_SUPABASE_REDIRECT_URL',
  'EXPO_PUBLIC_SUPABASE_WEB_REDIRECT_URL',
  'EXPO_PUBLIC_ENABLE_CLOUD_SYNC',
  'EXPO_PUBLIC_PRIVACY_POLICY_URL',
  'EXPO_PUBLIC_TERMS_URL',
  'EXPO_PUBLIC_SUPPORT_URL',
];

const disallowedVariables = [
  {
    key: 'EXPO_PUBLIC_PLAN_TIER_PREVIEW',
    description: 'must be empty for production releases.',
    isInvalid: (value) => value.trim().length > 0,
  },
  {
    key: 'EXPO_PUBLIC_DEV_BYPASS_ENABLED',
    description: 'must be false for production releases.',
    isInvalid: (value) => ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase()),
  },
  {
    key: 'EXPO_PUBLIC_DEV_BYPASS_EMAILS',
    description: 'must be empty for production releases.',
    isInvalid: (value) => value.trim().length > 0,
  },
];

const missing = requiredVariables.filter((key) => {
  const value = process.env[key];
  return typeof value !== 'string' || value.trim().length === 0;
});

const invalid = disallowedVariables.filter(({ key, isInvalid }) => {
  const value = process.env[key];
  return typeof value === 'string' && isInvalid(value);
});

if (missing.length > 0 || invalid.length > 0) {
  console.error('EAS production environment validation failed.');
  if (missing.length > 0) {
    console.error('Missing required variables:');
    for (const key of missing) {
      console.error(`- ${key}`);
    }
  }
  if (invalid.length > 0) {
    console.error('Invalid production variable values:');
    for (const rule of invalid) {
      console.error(`- ${rule.key}: ${rule.description}`);
    }
  }
  process.exit(1);
}

console.log('EAS production environment validation passed.');
