Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$dateStamp = Get-Date -Format "yyyy-MM-dd"
$evidenceDir = Join-Path $repoRoot "docs\security\evidence\$dateStamp"
$androidDir = Join-Path $repoRoot "android"
$backendDir = Join-Path $repoRoot "backend"

New-Item -ItemType Directory -Force -Path $evidenceDir | Out-Null

function Invoke-And-Capture {
  param(
    [Parameter(Mandatory = $true)][string]$Command,
    [Parameter(Mandatory = $true)][string]$OutputFile,
    [string]$WorkingDirectory = $repoRoot
  )

  Push-Location $WorkingDirectory
  try {
    Write-Host "Running: $Command"
    $hasNativeCommandPreference = Test-Path variable:PSNativeCommandUseErrorActionPreference
    if ($hasNativeCommandPreference) {
      $previousNativeCommandPreference = $PSNativeCommandUseErrorActionPreference
      $PSNativeCommandUseErrorActionPreference = $false
    }
    $previousErrorActionPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
      $output = Invoke-Expression $Command 2>&1
    } finally {
      $ErrorActionPreference = $previousErrorActionPreference
      if ($hasNativeCommandPreference) {
        $PSNativeCommandUseErrorActionPreference = $previousNativeCommandPreference
      }
    }
    $text = ($output | Out-String)
    Set-Content -Path $OutputFile -Value $text
    return $LASTEXITCODE
  } finally {
    Pop-Location
  }
}

function Assert-Success {
  param(
    [Parameter(Mandatory = $true)][int]$ExitCode,
    [Parameter(Mandatory = $true)][string]$Step,
    [Parameter(Mandatory = $true)][string]$OutputFile
  )

  if ($ExitCode -ne 0) {
    throw "$Step failed (exit code $ExitCode). See $OutputFile"
  }
}

Write-Host "Collecting release evidence into $evidenceDir"

# Build merged release manifest and copy it into evidence folder.
Push-Location $androidDir
try {
  $hasNativeCommandPreference = Test-Path variable:PSNativeCommandUseErrorActionPreference
  if ($hasNativeCommandPreference) {
    $previousNativeCommandPreference = $PSNativeCommandUseErrorActionPreference
    $PSNativeCommandUseErrorActionPreference = $false
  }
  $previousErrorActionPreference = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  $hadNodeEnv = Test-Path env:NODE_ENV
  $previousNodeEnv = $env:NODE_ENV
  if (-not $hadNodeEnv -or [string]::IsNullOrWhiteSpace($previousNodeEnv)) {
    $env:NODE_ENV = 'production'
  }
  try {
    $gradleOutput = & cmd /c ".\gradlew :app:processReleaseMainManifest --console=plain" 2>&1
  } finally {
    if ($hadNodeEnv) {
      $env:NODE_ENV = $previousNodeEnv
    } else {
      Remove-Item env:NODE_ENV -ErrorAction SilentlyContinue
    }
    $ErrorActionPreference = $previousErrorActionPreference
    if ($hasNativeCommandPreference) {
      $PSNativeCommandUseErrorActionPreference = $previousNativeCommandPreference
    }
  }
  ($gradleOutput | Out-String).TrimEnd() | Out-Host
  if ($LASTEXITCODE -ne 0) {
    throw "Gradle task :app:processReleaseMainManifest failed with exit code $LASTEXITCODE."
  }
} finally {
  Pop-Location
}

$mergedManifestPath = Join-Path $repoRoot "android\app\build\intermediates\merged_manifest\release\processReleaseMainManifest\AndroidManifest.xml"
if (-not (Test-Path $mergedManifestPath)) {
  throw "Merged release manifest not found at $mergedManifestPath"
}
Copy-Item -Path $mergedManifestPath -Destination (Join-Path $evidenceDir "AndroidManifest.release.merged.xml") -Force

# Manifest policy gate output.
$manifestCheckOutput = Join-Path $evidenceDir "android-manifest-check.txt"
$manifestCheckExit = Invoke-And-Capture `
  -Command "& `"$repoRoot\scripts\security\check-android-manifest.ps1`" -ManifestPath `"$mergedManifestPath`"" `
  -OutputFile $manifestCheckOutput
Assert-Success -ExitCode $manifestCheckExit -Step "Android manifest security check" -OutputFile $manifestCheckOutput

# Dependency audit reports.
$rootAuditOutput = Join-Path $evidenceDir "npm-audit-root.json"
$rootAuditExit = Invoke-And-Capture `
  -Command "npm audit --omit=dev --json" `
  -OutputFile $rootAuditOutput `
  -WorkingDirectory $repoRoot
Assert-Success -ExitCode $rootAuditExit -Step "Root dependency audit" -OutputFile $rootAuditOutput

$backendAuditOutput = Join-Path $evidenceDir "npm-audit-backend.json"
$backendAuditExit = Invoke-And-Capture `
  -Command "npm audit --omit=dev --json" `
  -OutputFile $backendAuditOutput `
  -WorkingDirectory $backendDir
Assert-Success -ExitCode $backendAuditExit -Step "Backend dependency audit" -OutputFile $backendAuditOutput

# EAS production env validation.
$easEnvValidationOutput = Join-Path $evidenceDir "eas-production-env-validation.txt"
$easEnvValidationExit = Invoke-And-Capture `
  -Command "npm run security:validate:eas-prod-env" `
  -OutputFile $easEnvValidationOutput `
  -WorkingDirectory $repoRoot
Assert-Success -ExitCode $easEnvValidationExit -Step "EAS production environment validation" -OutputFile $easEnvValidationOutput

# Backend deploy/auth policy script checks.
$deployValidationOutput = Join-Path $evidenceDir "supabase-deploy-script-validation.txt"
$deployValidationExit = Invoke-And-Capture `
  -Command "npm run supabase:functions:validate-deploy" `
  -OutputFile $deployValidationOutput `
  -WorkingDirectory $backendDir
Assert-Success -ExitCode $deployValidationExit -Step "Supabase deploy script validation" -OutputFile $deployValidationOutput

$backendEnvValidationOutput = Join-Path $evidenceDir "backend-production-env-validation.txt"
$backendEnvValidationExit = Invoke-And-Capture `
  -Command '$env:SUPABASE_DEPLOY_ENV="production"; npm run security:validate:prod-env' `
  -OutputFile $backendEnvValidationOutput `
  -WorkingDirectory $backendDir
Assert-Success -ExitCode $backendEnvValidationExit -Step "Backend production environment validation" -OutputFile $backendEnvValidationOutput

# Static CORS checks (no wildcard headers in edge functions).
$functionsDir = Join-Path $repoRoot "backend\supabase\functions"
$hasNativeCommandPreference = Test-Path variable:PSNativeCommandUseErrorActionPreference
if ($hasNativeCommandPreference) {
  $previousNativeCommandPreference = $PSNativeCommandUseErrorActionPreference
  $PSNativeCommandUseErrorActionPreference = $false
}
$previousErrorActionPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
  $wildcardCorsMatches = & rg -n --fixed-strings -e "Access-Control-Allow-Origin': '*'" -e 'Access-Control-Allow-Origin": "*"' -- $functionsDir 2>$null
} finally {
  $ErrorActionPreference = $previousErrorActionPreference
  if ($hasNativeCommandPreference) {
    $PSNativeCommandUseErrorActionPreference = $previousNativeCommandPreference
  }
}
if ($LASTEXITCODE -eq 0) {
  Set-Content -Path (Join-Path $evidenceDir "cors-wildcard-check.txt") -Value ($wildcardCorsMatches | Out-String)
} else {
  Set-Content -Path (Join-Path $evidenceDir "cors-wildcard-check.txt") -Value "No wildcard CORS headers found in edge functions."
}

# JWT bypass checks in backend deploy scripts.
$backendPackagePath = Join-Path $backendDir "package.json"
$hasNativeCommandPreference = Test-Path variable:PSNativeCommandUseErrorActionPreference
if ($hasNativeCommandPreference) {
  $previousNativeCommandPreference = $PSNativeCommandUseErrorActionPreference
  $PSNativeCommandUseErrorActionPreference = $false
}
$previousErrorActionPreference = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
  $jwtBypassMatches = & rg -n -- "--no-verify-jwt" -- $backendPackagePath 2>$null
} finally {
  $ErrorActionPreference = $previousErrorActionPreference
  if ($hasNativeCommandPreference) {
    $PSNativeCommandUseErrorActionPreference = $previousNativeCommandPreference
  }
}
if ($LASTEXITCODE -eq 0) {
  Set-Content -Path (Join-Path $evidenceDir "jwt-bypass-usage.txt") -Value ($jwtBypassMatches | Out-String)
} else {
  Set-Content -Path (Join-Path $evidenceDir "jwt-bypass-usage.txt") -Value "No --no-verify-jwt usage found."
}

$summary = @"
# Release Security Evidence ($dateStamp)

## Generated Artifacts
- AndroidManifest.release.merged.xml
- android-manifest-check.txt
- npm-audit-root.json
- npm-audit-backend.json
- eas-production-env-validation.txt
- supabase-deploy-script-validation.txt
- backend-production-env-validation.txt
- cors-wildcard-check.txt
- jwt-bypass-usage.txt

## Manual Verification Remaining
- Run live auth/CORS negative tests against deployed ai-assistant, state-sync, account-delete, and ai-report.
- Run live webhook authorization/idempotency tests against deployed revenuecat-webhook.
- Capture in-app and web account deletion flow screenshots/video with production endpoints.
- Verify store listing URLs (privacy policy, account deletion, support) from public internet.
"@
Set-Content -Path (Join-Path $evidenceDir "README.md") -Value $summary

Write-Host "Evidence collection complete: $evidenceDir"
