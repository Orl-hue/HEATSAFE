# ESP32 firmware credentials

Before uploading, run `.\setup-credentials.ps1` in PowerShell from this folder.
It prompts for the hotspot name, hidden password and hidden existing device API
key, writes the Git-ignored `credentials.h`, and prints only the hash registry
value needed for the server. Do not commit or share `credentials.h`.

The device API key is the original 32-byte key (64 hexadecimal characters), not
its SHA-256 hash. Configure the matching lowercase SHA-256 hash on the server
for this node ID.

The firmware still compiles if `credentials.h` is absent, but it will report
that Wi-Fi is not configured and will not connect. A sensor API key is required
before sending telemetry.

If credentials were previously exposed, rotate the hotspot password and revoke
the old device key on the server before running the setup script. Add its printed
`SENSOR_KEY_HASHES` value to Vercel for `HS-01` and redeploy Production before
uploading.
