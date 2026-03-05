import fs from 'node:fs';

const packagePath = new URL('../package.json', import.meta.url);
const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
const scripts = packageJson.scripts ?? {};

const authenticatedFunctionScripts = [
  'supabase:functions:deploy',
  'supabase:functions:serve',
  'supabase:functions:deploy:state-sync',
  'supabase:functions:serve:state-sync',
  'supabase:functions:deploy:account-delete',
  'supabase:functions:serve:account-delete',
  'supabase:functions:deploy:ai-report',
  'supabase:functions:serve:ai-report',
];

const failures = [];

for (const scriptName of authenticatedFunctionScripts) {
  const command = scripts[scriptName];
  if (typeof command !== 'string') {
    failures.push(`${scriptName} is missing.`);
    continue;
  }
  if (command.includes('--no-verify-jwt')) {
    failures.push(`${scriptName} must not use --no-verify-jwt.`);
  }
}

const billingDeploy = scripts['supabase:functions:deploy:billing'];
if (typeof billingDeploy !== 'string' || !billingDeploy.includes('--no-verify-jwt')) {
  failures.push('supabase:functions:deploy:billing must use --no-verify-jwt for webhook auth mode.');
}

if (failures.length > 0) {
  console.error('Supabase deploy script validation failed:');
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log('Supabase deploy script validation passed.');
