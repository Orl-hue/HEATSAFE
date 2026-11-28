$ErrorActionPreference = 'Stop'

$folder = $PSScriptRoot
$credentialsPath = Join-Path $folder 'credentials.h'

if (Test-Path -LiteralPath $credentialsPath) {
    $existing = Get-Content -Raw -LiteralPath $credentialsPath
    $existingKey = [regex]::Match(
        $existing,
        '(?m)^\s*#define\s+HEATSAFE_SENSOR_API_KEY\s+"([^"]*)"'
    ).Groups[1].Value
    if ($existingKey -match '^[a-fA-F0-9]{64}$') {
        throw 'credentials.h already contains a device key. Refusing to overwrite it.'
    }
}

$ssid = Read-Host 'Enter the exact 2.4 GHz hotspot name'
if ([string]::IsNullOrWhiteSpace($ssid) -or $ssid.Contains("`r") -or $ssid.Contains("`n")) {
    throw 'Hotspot name is empty or contains a newline.'
}

$securePassword = Read-Host 'Enter the rotated hotspot password (input is hidden)' -AsSecureString
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
    $password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
    $securePassword.Dispose()
}
if ([string]::IsNullOrEmpty($password) -or $password.Contains("`r") -or $password.Contains("`n")) {
    throw 'Hotspot password is empty or contains a newline.'
}

$secureKey = Read-Host 'Enter your existing 64-character device API key (input is hidden)' -AsSecureString
$keyPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try {
    $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($keyPointer)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($keyPointer)
    $secureKey.Dispose()
}
if ($key -notmatch '^[a-fA-F0-9]{64}$') {
    throw 'Device API key must be exactly 64 hexadecimal characters; enter the original device key, not its hash or JSON registry.'
}

$keyBytes = [Text.Encoding]::UTF8.GetBytes($key)
$sha256 = [Security.Cryptography.SHA256]::Create()
try {
    $keyHash = [BitConverter]::ToString($sha256.ComputeHash($keyBytes)).Replace('-', '').ToLowerInvariant()
} finally {
    $sha256.Dispose()
    [Array]::Clear($keyBytes, 0, $keyBytes.Length)
}

$ssidLiteral = $ssid.Replace('\', '\\').Replace('"', '\"')
$passwordLiteral = $password.Replace('\', '\\').Replace('"', '\"')
$contents = @"
#pragma once

#define HEATSAFE_WIFI_SSID "$ssidLiteral"
#define HEATSAFE_WIFI_PASSWORD "$passwordLiteral"
#define HEATSAFE_SENSOR_API_KEY "$key"
"@
[IO.File]::WriteAllText($credentialsPath, $contents + "`n", [Text.UTF8Encoding]::new($false))
$ssid = $null
$ssidLiteral = $null
$password = $null
$passwordLiteral = $null
$key = $null
$contents = $null

$registry = @{ 'HS-01' = $keyHash } | ConvertTo-Json -Compress
Write-Output ''
Write-Output 'Local credentials saved to the Git-ignored credentials.h.'
Write-Output 'Set SENSOR_KEY_HASHES in Vercel to this value, then redeploy Production:'
Write-Output $registry
Write-Output ''
Write-Output 'The raw device key was not printed. Keep credentials.h private.'
