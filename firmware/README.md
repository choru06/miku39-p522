# P522 physical DPI-button patch

Use the exact mouse image `P522_MOUSE_V01_00_04.bin` from the official ASUS
firmware package or an installed copy of ASUS Gear. Check the image hash against
`STOCK` in `patch_p522.py`. The desktop settings app does not flash firmware.

```sh
python firmware/patch_p522.py P522_MOUSE_V01_00_04.bin P522_MOUSE_V01_00_04_patched.bin
python -m unittest discover -s firmware
```

The patch clears bit 5 after combining the raw physical button mask and the
latched inputs, before debounce. It replaces 20 Thumb instruction bytes and
updates the four-byte application checksum. The firmware still reports version
1.00.04. The sensor's configured DPI remains editable through normal settings.
Electrical GPIO wake activity is outside the scope of the patch.

## USB recovery

The mouse normally enumerates as `0B05:1C59`. In the tested unit, plugging
the powered-off mouse into USB while holding left, right, and wheel click entered
the independent bootloader (`0B05:1C5D`). With no updater running, reconnecting
without buttons returned the mouse to normal mode. The vendor's Windows updater
successfully restored the original image from that bootloader and rebooted the
mouse. That recovery test precedes the experimental patch test.

The vendor update configuration uses a 112 KiB offset, 160 KiB app region, and
4 KiB pages. The observed write range was `[0x1C000, 0x44000)` on both stock
restoration and the subsequent patch installation. Bootloader and dongle
updates use different paths and are out of scope.

Keep the original ASUS package available before experimenting with the patch.
Confirm the hardware IDs and tested button recovery on your unit before any
write, and keep USB connected for the full programming operation. Other models,
versions, and bootloaders have unknown compatibility.

Local verification on one Windows P522 included stock restoration, patched
checksum and boot, and a user-confirmed wired input test. The full scanner was
also emulated over 15,360 ticks per image against stock with the DPI button
released. The simulation does not cover hardware and interrupt interleavings.

This repository distributes a patch generator, not ASUS firmware or updater
binaries.
