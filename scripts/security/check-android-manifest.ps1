param(
  [string]$ManifestPath = "",
  [switch]$SkipBuild
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$androidDir = Join-Path $repoRoot "android"

if (-not $ManifestPath) {
  $ManifestPath = Join-Path $repoRoot "android\app\build\intermediates\merged_manifest\release\processReleaseMainManifest\AndroidManifest.xml"
}

if (-not $SkipBuild) {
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
      Write-Error "Gradle task :app:processReleaseMainManifest failed with exit code $LASTEXITCODE."
    }
  } finally {
    Pop-Location
  }
} elseif (-not (Test-Path $ManifestPath)) {
  Write-Error "Merged release manifest not found at $ManifestPath"
}

if (-not (Test-Path $ManifestPath)) {
  Write-Error "Merged release manifest still not found at $ManifestPath"
}

[xml]$manifestXml = Get-Content -Path $ManifestPath -Raw
$manifestNode = $manifestXml.manifest
$androidNs = "http://schemas.android.com/apk/res/android"

$declaredPermissions = @()
foreach ($permissionNode in @($manifestNode.'uses-permission')) {
  if ($null -eq $permissionNode) {
    continue
  }
  $permissionName = $permissionNode.GetAttribute("name", $androidNs)
  if ($permissionName) {
    $declaredPermissions += $permissionName
  }
}

$blockedPermissions = @(
  "android.permission.SYSTEM_ALERT_WINDOW",
  "android.permission.READ_EXTERNAL_STORAGE",
  "android.permission.WRITE_EXTERNAL_STORAGE"
)

$requiredPermissions = @(
  "android.permission.RECORD_AUDIO",
  "android.permission.POST_NOTIFICATIONS"
)

$errors = New-Object System.Collections.Generic.List[string]

foreach ($blocked in $blockedPermissions) {
  if ($declaredPermissions -contains $blocked) {
    $errors.Add("Blocked permission present: $blocked")
  }
}

foreach ($required in $requiredPermissions) {
  if ($declaredPermissions -notcontains $required) {
    $errors.Add("Required permission missing: $required")
  }
}

$applicationNode = @($manifestNode.application)[0]
if ($null -eq $applicationNode) {
  $errors.Add("Application node not found in manifest.")
} else {
  $allowBackup = $applicationNode.GetAttribute("allowBackup", $androidNs)
  if ($allowBackup -ne "false") {
    $errors.Add("android:allowBackup must be false (found '$allowBackup').")
  }

  $usesCleartext = $applicationNode.GetAttribute("usesCleartextTraffic", $androidNs)
  if ($usesCleartext -eq "true") {
    $errors.Add("android:usesCleartextTraffic must not be true in release.")
  }
}

if ($errors.Count -gt 0) {
  Write-Output "Android manifest security check failed:"
  foreach ($errorMessage in $errors) {
    Write-Output " - $errorMessage"
  }
  exit 1
}

Write-Output "Android manifest security check passed."
Write-Output "Manifest: $ManifestPath"
Write-Output "Permissions: $($declaredPermissions.Count)"
