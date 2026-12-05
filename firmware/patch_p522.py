"""Produce a DPI-button-disabled P522 1.00.04 image from a verified vendor file."""

import argparse
import hashlib
import struct
from pathlib import Path

STOCK = "b78c45afe1733966c9f6bd2b5e983387917c30ffae589ecf43c4b09dbe38fb39"
PATCHED = "327f658b77d19c33d55881bc219ff198b9189db8451e721879208053e3923fab"
IMAGE_SIZE = 0x7F000
APP_START = 0x1C000
CHECKSUM = 0x43FFC
PATCH_START = 0x2F980
ORIGINAL_BLOCK = bytes.fromhex("90 4e 24 36 31 68 01 43 a9 60 30 68 df f8 38 b2 ab f1 20 0b")
MASKED_BLOCK = bytes.fromhex("a6 f1 20 0b 2e 46 24 36 31 68 01 43 21 f0 20 01 a9 60 30 68")


def sha256(image):
    return hashlib.sha256(image).hexdigest()


def checksum(image):
    return sum(word for (word,) in struct.iter_unpack("<I", image[APP_START:CHECKSUM])) & 0xFFFFFFFF


def patch(image):
    if len(image) != IMAGE_SIZE or sha256(image) != STOCK:
        raise ValueError("Expected the exact ASUS P522 mouse application image V01_00_04.")
    end = PATCH_START + len(ORIGINAL_BLOCK)
    if image[PATCH_START:end] != ORIGINAL_BLOCK or checksum(image) != struct.unpack_from("<I", image, CHECKSUM)[0]:
        raise ValueError("Unexpected instruction bytes or original checksum.")
    result = bytearray(image)
    result[PATCH_START:end] = MASKED_BLOCK
    struct.pack_into("<I", result, CHECKSUM, checksum(result))
    if sha256(result) != PATCHED:
        raise ValueError("Result did not match the audited candidate.")
    return bytes(result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path, help="original ASUS P522_MOUSE_V01_00_04.bin")
    parser.add_argument("output", type=Path, help="new firmware file path")
    args = parser.parse_args()
    try:
        result = patch(args.original.read_bytes())
        with args.output.open("xb") as output:
            output.write(result)
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    print(f"{sha256(result)}  {args.output}")


if __name__ == "__main__":
    main()
