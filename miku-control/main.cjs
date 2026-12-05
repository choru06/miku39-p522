'use strict';

const { app, BrowserWindow, ipcMain, session } = require('electron');
const { randomUUID } = require('node:crypto');
const { mkdtemp, readFile, rename, unlink, writeFile } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const smoke = process.argv.includes('--miku-smoke');
const smokeImage = process.argv.find((arg) => arg.startsWith('--miku-smoke-screenshot='));
const smokeCompact = process.argv.includes('--miku-smoke-compact');
const smokeMedium = process.argv.includes('--miku-smoke-medium');
const smokeArt = process.argv.includes('--miku-smoke-art');
const entry = path.join(__dirname, 'index.html');
const entryUrl = pathToFileURL(entry).href;
const assetFilter = { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] };
const pollingRates = new Set([125, 250, 500, 1000]);
const lightingModes = new Set(['off', 'static', 'breathing', 'spectrum', 'reactive']);
let mainWindow;
let hidQueue = Promise.resolve();
let presetQueue = Promise.resolve();

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateDeviceId(id) {
  if (typeof id !== 'string' || id.length === 0 || id.length > 512 || id.includes('\0')) {
    throw new Error('Select a connected P522 mouse.');
  }
}

function validateSettings(input, allowEmpty = false) {
  if (!object(input) || Object.keys(input).some((key) => !['dpi', 'activeDpi', 'polling', 'lighting'].includes(key))) {
    throw new Error('Invalid mouse settings.');
  }
  const result = {};
  if (Object.hasOwn(input, 'dpi')) {
    if (!Array.isArray(input.dpi) || input.dpi.length < 1 || input.dpi.length > 4 ||
      !input.dpi.every((value) => Number.isInteger(value) && value >= 50 && value <= 36000)) {
      throw new Error('Choose valid DPI values for the available stages.');
    }
    result.dpi = input.dpi.slice();
  }
  if (Object.hasOwn(input, 'activeDpi')) {
    const stageCount = result.dpi?.length ?? 4;
    if (!Number.isInteger(input.activeDpi) || input.activeDpi < 0 || input.activeDpi >= stageCount) {
      throw new Error('Select a valid active DPI stage.');
    }
    result.activeDpi = input.activeDpi;
  }
  if (Object.hasOwn(input, 'polling')) {
    if (!pollingRates.has(input.polling)) throw new Error('Unsupported polling rate.');
    result.polling = input.polling;
  }
  if (Object.hasOwn(input, 'lighting')) {
    const value = input.lighting;
    if (!object(value) || Object.keys(value).some((key) => !['mode', 'color', 'brightness'].includes(key)) ||
      !lightingModes.has(value.mode) || typeof value.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value.color) ||
      !Number.isInteger(value.brightness) || value.brightness < 0 || value.brightness > 100) {
      throw new Error('Choose a lighting mode, a hex color, and brightness from 0 to 100.');
    }
    result.lighting = { mode: value.mode, color: value.color.toUpperCase(), brightness: value.brightness };
  }
  if (!allowEmpty && Object.keys(result).length === 0) throw new Error('Choose settings to apply first.');
  return result;
}

function validatePresets(items) {
  if (!Array.isArray(items) || items.length > 100) throw new Error('A maximum of 100 presets can be stored.');
  const ids = new Set();
  return items.map((item) => {
    if (!object(item) || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(item.id) ||
      typeof item.name !== 'string' || item.name.trim().length < 1 || item.name.length > 80 || ids.has(item.id)) {
      throw new Error('Preset identifiers and names must be valid and unique.');
    }
    ids.add(item.id);
    return { id: item.id, name: item.name.trim(), settings: validateSettings(item.settings, true) };
  });
}

function presetsFile() {
  return path.join(app.getPath('userData'), 'presets.json');
}

async function loadPresets() {
  try {
    const content = await readFile(presetsFile(), 'utf8');
    if (content.length > 100_000) throw new Error('Preset file is too large.');
    return validatePresets(JSON.parse(content));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function storePresets(presets) {
  const destination = presetsFile();
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(presets, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    await rename(temporary, destination);
    return presets;
  } catch (error) {
    await unlink(temporary).catch(() => {});
    throw error;
  }
}

function hidRequest(action) {
  const next = hidQueue.then(action);
  hidQueue = next.catch(() => {});
  return next;
}

function presetRequest(action) {
  const next = presetQueue.then(action);
  presetQueue = next.catch(() => {});
  return next;
}

function checkedIpc(channel, action) {
  ipcMain.handle(`miku:${channel}`, (event, ...args) => {
    const frame = event.senderFrame;
    if (event.sender !== mainWindow?.webContents || !frame || frame !== event.sender.mainFrame ||
      frame.url.split('#')[0] !== entryUrl) {
      throw new Error('Invalid settings request origin.');
    }
    return action(...args);
  });
}

function registerIpc() {
  checkedIpc('scan', () => hidRequest(async () => {
    try {
      return await require('./device.cjs').scan();
    } catch (error) {
      return { devices: [], error: error instanceof Error ? error.message : String(error) };
    }
  }));
  checkedIpc('read', (id) => {
    validateDeviceId(id);
    return hidRequest(() => require('./device.cjs').read(id));
  });
  checkedIpc('apply', (id, changes, expectedProfile) => {
    validateDeviceId(id);
    const settings = validateSettings(changes);
    if (!Number.isInteger(expectedProfile) || expectedProfile < 1 || expectedProfile > 5) {
      throw new Error('Read the active mouse profile before applying changes.');
    }
    return hidRequest(() => require('./device.cjs').apply(id, settings, expectedProfile));
  });
  checkedIpc('loadPresets', () => presetRequest(loadPresets));
  checkedIpc('savePresets', (input) => {
    const presets = validatePresets(input);
    return presetRequest(() => storePresets(presets));
  });
}

async function openWindow() {
  mainWindow = new BrowserWindow({
    title: 'Miku Control',
    width: 1280,
    height: 850,
    minWidth: 460,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#a9e0d5',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      backgroundThrottling: !smoke,
    },
  });
  const window = mainWindow;
  window.setMenuBarVisibility(false);
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.on('closed', () => { if (mainWindow === window) mainWindow = undefined; });
  await window.loadFile(entry);
  if (!smoke) window.show();
  return window;
}

function singleInstance() {
  if (smoke) return true;
  if (!app.requestSingleInstanceLock()) return false;
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  return true;
}

async function verifyApp(window) {
  if (smokeCompact) window.setContentSize(480, 720);
  if (smokeMedium) window.setContentSize(768, 800);
  const result = await window.webContents.executeJavaScript(`(async () => {
    const verify = (condition, message) => { if (!condition) throw new Error(message); };
    const waitFor = async (condition, message) => {
      for (let retry = 0; retry < 400; retry++) {
        if (await condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error(message);
    };
    const $ = (id) => document.getElementById(id);
    verify(typeof window.require === 'undefined' && typeof window.miku?.scan === 'function',
      'Expected an isolated renderer with the Miku bridge.');
    const scan = await window.miku.scan();
    verify(Number.isInteger(scan.devices?.length) && !scan.error, scan.error ?? 'Invalid scan response.');
    verify((await window.miku.loadPresets()).length === 0, 'Expected a fresh smoke profile.');
    await waitFor(() => !$('preview').disabled, 'Renderer did not initialize controls.');
    $('preview').click();
    await waitFor(() => $('connection').dataset.state === 'preview', 'Preview mode failed.');
    const firstStage = () => $('dpi-list').querySelector('input[type="number"]');
    await waitFor(firstStage, 'DPI stage editor did not render.');
    const editor = firstStage();
    const slider = editor.parentElement.querySelector('input[type="range"]');
    const liveRow = $('dpi-list').querySelector('[data-active="true"]');
    const liveDpi = $('live-dpi').textContent;
    const initialStage = $('current-stage').value;
    $('current-stage').value = '0';
    $('current-stage').dispatchEvent(new Event('change', { bubbles: true }));
    verify(liveRow?.querySelector('.stage-status')?.textContent === '사용 중' && $('live-dpi').textContent === liveDpi,
      'A pending stage selection changed the live state.');
    verify(!$('apply').disabled, 'Selecting another stage did not enable Apply.');
    $('current-stage').value = initialStage;
    $('current-stage').dispatchEvent(new Event('change', { bubbles: true }));
    editor.value = editor.valueAsNumber + Number(editor.step);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    verify(slider.valueAsNumber === editor.valueAsNumber, 'DPI number input did not update its slider.');
    const editedDpi = editor.valueAsNumber + Number(editor.step);
    slider.value = editedDpi;
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    verify(editor.valueAsNumber === editedDpi, 'DPI slider did not update the selected stage.');
    verify(!$('apply').disabled, 'Editing DPI did not enable Apply.');
    $('apply').click();
    await waitFor(() => $('apply').disabled && firstStage()?.valueAsNumber === editedDpi, 'Preview Apply did not accept DPI.');
    document.querySelector('[data-view="presets"]').click();
    $('preset-name').value = 'Smoke test';
    $('save-preset').requestSubmit();
    await waitFor(() => $('preset-list').textContent.includes('Smoke test'), 'Renderer failed to save its preset.');
    const presets = await window.miku.loadPresets();
    verify(presets.length === 1 && presets[0].settings.dpi[0] === editedDpi, 'Saved preset did not round-trip.');
    document.querySelector('[data-view="performance"]').click();
    await waitFor(() => !$('performance').hidden && $('presets').hidden, 'Performance panel did not reopen.');
    document.querySelector('[data-view="lighting"]').click();
    verify(!$('lighting').hidden && !$('light-fields').disabled, 'Lighting controls did not open.');
    document.querySelector('[data-view="performance"]').click();
    let wallpapersChecked = 0;
    if (${smokeArt}) {
      const picker = $('wallpaper-choice');
      const layer = document.querySelector('.wallpaper');
      const choose = (value) => {
        picker.value = value;
        picker.dispatchEvent(new Event('change', { bubbles: true }));
      };
      for (const option of picker.options) {
        const value = option.value;
        choose(value);
        const kind = value === 'mouse' || value === 'campaign' ? value : 'photo';
        await waitFor(() => localStorage.getItem('miku-wallpaper') === value &&
          layer.dataset.art === kind, 'Wallpaper did not load: ' + value);
        const image = kind === 'photo' ? $('wallpaper-photo') : layer.querySelector('.wallpaper-miku');
        await waitFor(() => image.naturalWidth > 0 && !image.hidden, 'Wallpaper is not visible: ' + value);
        wallpapersChecked++;
      }
      choose('campaign');
      await waitFor(() => layer.dataset.art === 'campaign', 'Could not restore default wallpaper.');
    }
    const viewport = document.documentElement.clientWidth;
    verify(document.documentElement.scrollWidth <= viewport, 'Horizontal overflow in the settings screen.');
    const pollingInViewport = $('poll-list').getBoundingClientRect().bottom <=
      Math.min(window.innerHeight, document.querySelector('.actions').getBoundingClientRect().top);
    if (!${smokeCompact}) verify(pollingInViewport, 'Polling options fall below the settings viewport.');
    return { title: document.title, devices: scan.devices.length, previewDpi: editedDpi, savedPreset: presets[0].name,
      viewport, pollingInViewport, officialImageLoaded: $('official-art').naturalWidth > 0, wallpapersChecked };
  })()`);
  if (smokeImage) {
    const imagePath = path.resolve(smokeImage.slice('--miku-smoke-screenshot='.length));
    await window.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
    const screenshot = await window.capturePage();
    if (screenshot.isEmpty()) throw new Error('Smoke screenshot was empty.');
    await writeFile(imagePath, screenshot.toPNG(), { flag: 'wx' });
  }
  console.log(JSON.stringify(result));
}

async function run() {
  if (!singleInstance()) { app.quit(); return; }
  if (smoke) {
    const directory = await mkdtemp(path.join(app.getPath('temp'), 'miku-smoke-'));
    app.setPath('userData', directory);
  }
  await app.whenReady();
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.on('will-download', (event) => event.preventDefault());
  session.defaultSession.webRequest.onBeforeRequest(assetFilter, (details, callback) => {
    const url = new URL(details.url);
    const officialArt = url.origin === 'https://dlcdnwebimgs.asus.com' ||
      (url.origin === 'https://www.asus.com' && url.pathname.startsWith('/event/TUFGamingxHatsuneMiku/v1/'));
    const allowed = details.webContentsId === mainWindow?.webContents.id && details.resourceType === 'image' &&
      officialArt && url.username === '' && url.password === '';
    callback({ cancel: !allowed });
  });
  session.defaultSession.webRequest.onBeforeSendHeaders(assetFilter, (details, callback) => {
    const requestHeaders = Object.fromEntries(Object.entries(details.requestHeaders)
      .filter(([key]) => !['referer', 'cookie'].includes(key.toLowerCase())));
    callback({ requestHeaders });
  });
  registerIpc();
  const window = await openWindow();
  if (smoke) {
    await verifyApp(window);
    app.exit(0);
  }
}

app.on('window-all-closed', () => app.quit());
run().catch((error) => {
  console.error(error);
  app.exit(1);
});
