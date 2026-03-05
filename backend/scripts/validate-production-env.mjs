const deploymentEnv = (process.env.SUPABASE_DEPLOY_ENV ?? process.env.NODE_ENV ?? '').trim().toLowerCase();
const isProduction = deploymentEnv === 'production';

function readBoolean(value, fallback) {
  if (value === undefined) {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }
  return fallback;
}

function parseOrigins(value) {
  if (!value) {
    return [];
  }
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

const requireAuthForAi = readBoolean(process.env.REQUIRE_AUTH_FOR_AI, true);
const allowAnonymousAi = readBoolean(process.env.ALLOW_ANON_AI, false);
const allowAiWithoutEntitlement = readBoolean(process.env.ALLOW_AI_WITHOUT_ENTITLEMENT, false);
const corsOrigins = parseOrigins(process.env.CORS_ORIGINS);

const failures = [];

if (!requireAuthForAi) {
  failures.push('REQUIRE_AUTH_FOR_AI must be true.');
}
if (allowAnonymousAi) {
  failures.push('ALLOW_ANON_AI must be false.');
}
if (allowAiWithoutEntitlement) {
  failures.push('ALLOW_AI_WITHOUT_ENTITLEMENT must be false.');
}

if (isProduction) {
  if (corsOrigins.length === 0) {
    failures.push('CORS_ORIGINS must be set in production.');
  }
  if (corsOrigins.includes('*')) {
    failures.push('CORS_ORIGINS must not include wildcard (*).');
  }
  if (corsOrigins.some((origin) => /^https?:\/\/localhost[:/]/i.test(origin))) {
    failures.push('CORS_ORIGINS must not include localhost entries in production.');
  }
}

if (failures.length > 0) {
  console.error('Backend production environment validation failed:');
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

if (!isProduction) {
  console.log(
    'Backend production environment validation passed (non-production mode). Set SUPABASE_DEPLOY_ENV=production for strict CORS origin checks.'
  );
} else {
  console.log('Backend production environment validation passed.');
}
