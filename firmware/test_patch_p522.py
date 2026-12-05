import unittest

from patch_p522 import APP_START, CHECKSUM, IMAGE_SIZE, checksum, patch


class PatchTests(unittest.TestCase):
    def test_refuses_wrong_image(self):
        with self.assertRaises(ValueError):
            patch(bytes(IMAGE_SIZE))

    def test_checksum_little_endian_and_wraparound(self):
        image = bytearray(IMAGE_SIZE)
        image[APP_START:APP_START + 8] = bytes.fromhex("ff ff ff ff 02 00 00 00")
        image[CHECKSUM:CHECKSUM + 4] = bytes.fromhex("55 55 55 55")
        self.assertEqual(checksum(image), 1)


if __name__ == "__main__":
    unittest.main()
