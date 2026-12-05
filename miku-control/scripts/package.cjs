'use strict';

const { chmod, mkdir, readFile, stat, writeFile } = require('node:fs/promises');
const path = require('node:path');
const tar = require('tar');

const source = path.resolve(__dirname, '..');
const manifest = require('../package.json');
const appName = 'Miku-Control';
const localCache = path.join(source, '.build-cache', 'electron');

async function main() {
  const [, , platform, arch] = process.argv;
  if (!['win32', 'linux'].includes(platform) || !['x64', 'arm64'].includes(arch)) {
    throw new Error('Usage: node scripts/package.cjs <win32|linux> <x64|arm64>');
  }

  for (const file of ['index.html', 'studio.js', 'studio.css', 'device.cjs', 'main.cjs', 'preload.cjs']) {
    if (!(await stat(path.join(source, file))).isFile()) throw new Error(`Missing app file: ${file}`);
  }

  const { packager } = await import('@electron/packager');
  const output = path.join(source, 'dist');
  await mkdir(output, { recursive: true });
  const directory = (await packager({
    dir: source,
    name: appName,
    executableName: appName,
    appVersion: manifest.version,
    electronVersion: manifest.devDependencies.electron,
    arch,
    platform,
    out: output,
    overwrite: true,
    asar: false,
    prune: true,
    download: { cacheRoot: localCache },
    ignore: [/^\/(?:\.build-cache|dist|scripts|test|\.github)(?:\/|$)/, /^\/linux(?:\/|$)/],
    ...(platform === 'linux' ? { extraResource: [path.join(source, 'linux', '70-miku-control.rules')] } : {}),
    ...(platform === 'win32' ? { win32metadata: { CompanyName: 'Miku Control' } } : {}),
  }))[0];

  const prebuild = `${platform === 'linux' ? 'HID_hidraw' : 'HID'}-${platform}-${arch}`;
  const addonPath = path.join(directory, 'resources', 'app', 'node_modules', 'node-hid', 'prebuilds', prebuild, 'node-napi-v4.node');
  const addon = await readFile(addonPath);
  const expectedMagic = platform === 'linux' ? '\x7FELF' : 'MZ';
  if (addon.subarray(0, expectedMagic.length).toString('latin1') !== expectedMagic) {
    throw new Error(`Unexpected native addon format: ${addonPath}`);
  }

  if (platform === 'linux') {
    const help = `Launch ./Miku-Control as your desktop user.

The package needs the standard Electron desktop libraries, plus libudev and libusb 1.0 for HID.
On Ubuntu 24.04 or newer, the HID libraries are libudev1 and libusb-1.0-0.

If the app recognizes the mouse but cannot open its HID controls, install the narrow udev rule:
  sudo install -m 0644 resources/70-miku-control.rules /etc/udev/rules.d/70-miku-control.rules
  sudo udevadm control --reload-rules
Then reconnect the mouse or dongle.
`;
    await writeFile(path.join(directory, 'LINUX.txt'), help, 'utf8');
    if (process.platform !== 'win32') {
      await Promise.all([appName, 'chrome-sandbox', 'chrome_crashpad_handler']
        .map((file) => chmod(path.join(directory, file), 0o755)));
    }
    const archive = path.join(output, `${path.basename(directory)}.tar.gz`);
    // Explicit modes preserve executability even when the package was built on Windows.
    await tar.c({ cwd: output, file: archive, gzip: true, portable: true, strict: true,
      onWriteEntry(entry) {
        if (entry.type === 'Directory') entry.mode = 0o755;
        if (entry.type === 'File') {
          const name = path.posix.basename(entry.path);
          entry.mode = name === appName || name === 'chrome-sandbox' || name === 'chrome_crashpad_handler' ? 0o755 : 0o644;
        }
      },
    }, [path.basename(directory)]);
  }
  console.log(`Packaged ${platform}/${arch}: ${directory}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
