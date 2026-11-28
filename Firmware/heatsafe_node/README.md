# ESP32 firmware credentials

Before uploading, run `.\setup-credentials.ps1` in PowerShell from this folder.
It prompts for the hotspot name, hidden password and hidden existing device API
key, writes the Git-ignored `credentials.h`, and prints only the hash registry
value needed for the server. Do not commit or share `credentials.h`.

The device API key is the original 32-byte key (64 hexadecimal characters), not
its SHA-256 hash. Configure the matching lowercase SHA-256 hash on the server
for this node ID.

## LCD 1602A Ver5.5 wiring

This firmware uses the display as a standard HD44780-compatible 16x2 LCD in
4-bit parallel mode. Install the Arduino `LiquidCrystal` library if it is not
already available:

```powershell
arduino-cli lib install LiquidCrystal
```

Use the pin-1 mark on the LCD header to identify its pins. Connect the LCD
through a **74HCT245** (or another 5 V logic buffer with 3.3 V-compatible
inputs); ESP32 GPIO is not 5 V tolerant, and a 5 V LCD may not reliably
recognize 3.3 V signals directly. Wire the buffer A-side to the ESP32 and
B-side to the LCD, set its direction A-to-B, enable its outputs, and connect
its supply to 5 V with a common ground.

For a standard 20-pin 74HCT245, the usual connections are VCC (pin 20) to 5 V,
GND (pin 10) to common ground, DIR (pin 1) HIGH for A-to-B, and active-low
`/OE` (pin 19) LOW to enable the outputs. Check the datasheet for your exact
part/package before wiring.

| LCD pin | LCD signal | Connection |
| --- | --- | --- |
| 1 | VSS | Common GND |
| 2 | VDD | Regulated 5 V |
| 3 | VO | Wiper (middle pin) of a 10 kOhm contrast potentiometer; other ends to 5 V and GND |
| 4 | RS | ESP32 GPIO13 through the 5 V buffer |
| 5 | RW | GND (write-only) |
| 6 | E | ESP32 GPIO14 through the 5 V buffer |
| 7-10 | DB0-DB3 | Leave unconnected in 4-bit mode |
| 11 | DB4 | ESP32 GPIO26 through the 5 V buffer |
| 12 | DB5 | ESP32 GPIO32 through the 5 V buffer |
| 13 | DB6 | ESP32 GPIO33 through the 5 V buffer |
| 14 | DB7 | ESP32 GPIO23 through the 5 V buffer |
| 15 | LED+ / A | 5 V through a current-limiting resistor if the display board does not already include one |
| 16 | LED- / K | GND |

Use matching 74HCT245 channels: GPIO13 A1 to LCD RS via B1, GPIO14 A2 to E
via B2, GPIO26 A3 to DB4 via B3, GPIO32 A4 to DB5 via B4, GPIO33 A5 to DB6
via B5, and GPIO23 A6 to DB7 via B6. The buffer must only drive signals
toward the LCD; LCD RW stays grounded.

Use a regulated supply suitable for the LCD backlight and join its ground to
ESP32 ground. Do not connect a separate supply in a way that back-feeds the
ESP32 5 V/USB rail. Check the LCD markings or datasheet for its backlight
current and resistor before powering it. The existing ESP32 pin assignments
for the BME280, RGB LED, buzzer, battery input, and charging-status input stay
unchanged.

The LCD shows the last valid temperature and humidity sample plus a status
line. Heat alarm commands still come from the server; the display does not
calculate heat index or create offline alarms. The screen and wiring still
need to be checked on the actual module and ESP32 hardware.

The firmware still compiles if `credentials.h` is absent, but it will report
that Wi-Fi is not configured and will not connect. A sensor API key is required
before sending telemetry.

If credentials were previously exposed, rotate the hotspot password and revoke
the old device key on the server before running the setup script. Add its printed
`SENSOR_KEY_HASHES` value to Vercel for `HS-01` and redeploy Production before
uploading.
