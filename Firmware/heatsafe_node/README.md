# ESP32 firmware credentials

Before uploading, copy `credentials.example.h` to `credentials.h` in this
folder, then enter the device's Wi-Fi name, Wi-Fi password, and node-specific
sensor API key in the local copy. `credentials.h` is ignored by Git and must
never be committed or shared.

The device API key is the original 32-byte key (64 hexadecimal characters), not
its SHA-256 hash. Configure the matching lowercase SHA-256 hash on the server
for this node ID.

The firmware still compiles if `credentials.h` is absent, but it will report
that Wi-Fi is not configured and will not connect. A sensor API key is required
before sending telemetry.

If credentials were previously exposed, revoke or rotate the Wi-Fi password and
sensor API key before using the device, then enter only their replacements in
the ignored local file.
