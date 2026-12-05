'use strict';

// P522 settings collection only. The application uses unnumbered 64-byte
// interrupt reports. HIDAPI requires the report-number placeholder on writes.
const VENDOR = 0x0b05;
const WIRED = 0x1c59;
const RECEIVER = 0x1c5a;
const DEVICE_NAME = 'ASUS TX Gaming Mouse Mini Miku';
const QUERY = 0x12;
const SET = 0x51;
const PROFILE = 0x50;
const RATE_OPTIONS = [125, 250, 500, 1000];
const DPI_LIMITS = { min: 100, max: 12000, step: 50 };
const LIGHT_MODES = new Map([[0, 'static'], [1, 'breathing'], [2, 'spectrum'], [4, 'reactive'], [6, 'battery']]);
const EDITABLE_LIGHT_MODES = ['off', 'static', 'breathing', 'spectrum', 'reactive'];
const SETUP_HINT = 'Linux에서는 P522 udev 규칙을 적용한 뒤 USB를 다시 연결해 줘.';

function matchingInterface(device) {
  return device.vendorId === VENDOR && [WIRED, RECEIVER].includes(device.productId) &&
    device.usagePage === 0xff01 && device.usage === 1 && typeof device.path === 'string' && Boolean(device.path);
}

function packet(command, parameter, selector = 0, data = []) {
  const bytes = Buffer.alloc(65);
  bytes[1] = command;
  bytes[2] = parameter;
  bytes.writeUInt16LE(selector, 3);
  Buffer.from(data).copy(bytes, 5);
  return bytes;
}

async function exchange(handle, request, { selector = request.readUInt16LE(3), minimum = 1 } = {}) {
  // Some platform backends count the host-side report number placeholder as
  // transmitted and some count only the 64-byte on-wire payload.
  if (await handle.write(request) < request.length - 1) throw new Error('P522 장치에 요청을 보내지 못했어.');
  const deadline = Date.now() + 800;
  for (let attempts = 0; attempts < 24; attempts += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    const report = await handle.read(remaining);
    if (!report?.length) break;
    // Some HID wrappers retain the leading zero on unnumbered input.
    const bytes = Buffer.from(report);
    const reply = bytes.length === 65 && bytes[0] === 0 ? bytes.subarray(1) : bytes;
    if (reply[0] === 0xff && reply[1] === 0xaa) throw new Error('P522 장치가 설정 요청을 거부했어.');
    if (reply.length < 4 || reply[0] !== request[1] || reply[1] !== request[2] ||
      (selector !== null && reply.readUInt16LE(2) !== selector)) continue;
    if (reply.length < minimum + 4) throw new Error('P522 장치가 너무 짧은 응답을 보냈어.');
    return reply.subarray(4);
  }
  throw new Error('P522 장치에서 설정 응답을 받지 못했어.');
}

function version(payload, offset) {
  const [patch, minor, major] = payload.subarray(offset, offset + 3);
  if ([patch, minor, major].some((value) => !Number.isInteger(value) || value === 255) ||
    (patch === 0 && minor === 0 && major === 0)) return undefined;
  return `${major.toString(16)}.${minor.toString(16).padStart(2, '0')}.${patch.toString(16).padStart(2, '0')}`;
}

function readDpiConfig(info, performance, stages, writable) {
  const index = info[7] - 1;
  const count = performance.readUInt16LE(10);
  if (count < 1 || count > 4) throw new Error('마우스가 지원 범위를 벗어나는 DPI 단계 수를 반환했어.');
  const raw = Array.from({ length: count }, (_, stage) => [stages.readUInt16LE(stage * 4), stages.readUInt16LE(stage * 4 + 2)]);
  const dpi = raw.map(([axisX]) => (axisX + 1) * DPI_LIMITS.step);
  const readable = dpi.every((value) => value >= DPI_LIMITS.min && value <= DPI_LIMITS.max);
  const activeDpiIndex = index >= 0 && index < count ? index : undefined;
  // Some profiles report an active stage index outside the enabled choices.
  // Leave the active-stage readout unset until the user explicitly selects one.
  const polling = RATE_OPTIONS[performance[8]];
  return {
    dpi: readable ? dpi : undefined,
    activeDpiIndex,
    activeDpi: readable && activeDpiIndex !== undefined ? dpi[activeDpiIndex] : undefined,
    polling,
    capabilities: {
      dpi: { write: writable && readable && raw.every(([x, y]) => x === y), limits: { ...DPI_LIMITS } },
      polling: { write: writable && polling !== undefined, options: RATE_OPTIONS.slice() },
    },
  };
}

function decodeLighting(payload) {
  if (payload[1] > 100 || !LIGHT_MODES.has(payload[0])) return undefined;
  return {
    mode: payload[1] === 0 ? 'off' : LIGHT_MODES.get(payload[0]),
    color: '#' + payload.subarray(2, 5).toString('hex'),
    brightness: payload[1],
  };
}

async function queryInfo(handle) {
  return exchange(handle, packet(QUERY, 0), { minimum: 14 });
}

async function readState(handle, productId) {
  const info = await queryInfo(handle);
  const wired = productId === WIRED;
  if (!info[4] && !wired) throw new Error('USB 동글은 연결됐지만 마우스가 2.4 GHz로 연결되지 않았어.');
  if (info[4] < 1 || info[4] > 5 || info[6] >= info[4]) throw new Error('P522 프로필 응답을 확인할 수 없었어.');
  const firmware = version(info, wired ? 0 : 10);
  const performance = await exchange(handle, packet(QUERY, 4), { minimum: 16 });
  const stages = await exchange(handle, packet(QUERY, 4, 2), { minimum: 16 });
  const state = { firmware, profile: info[6] + 1, ...readDpiConfig(info, performance, stages, wired) };

  // A shared effect is mirrored in three stored lighting zones. Display zone
  // zero, but only make editing available when this snapshot is uniform.
  const zones = [];
  for (let zone = 0; zone < 3; zone += 1) {
    const reply = await exchange(handle, packet(QUERY, 3, zone), { selector: 0, minimum: 9 });
    zones.push(reply.subarray(0, 9));
  }
  const lighting = decodeLighting(zones[0]);
  if (lighting) {
    state.lighting = lighting;
    state.capabilities.lighting = {
      write: wired && zones.every((zone) => zone.equals(zones[0])),
      modes: EDITABLE_LIGHT_MODES.slice(),
      brightness: true,
      color: true,
    };
  }
  const recheck = await queryInfo(handle);
  if (recheck[6] !== info[6]) throw new Error('설정을 읽는 중 장치 프로필이 바뀌었어. 다시 시도해 줘.');
  return { state, lightingPayload: zones[0] };
}

function planChanges(before, changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes) ||
    Object.keys(changes).some((key) => !['dpi', 'activeDpi', 'polling', 'lighting'].includes(key))) {
    throw new Error('지원하지 않는 마우스 설정이야.');
  }
  const { state, lightingPayload } = before;
  const pending = [];
  let expectedDpi = state.dpi;
  const activeIndex = changes.activeDpi ?? state.activeDpiIndex;
  if (Object.hasOwn(changes, 'dpi')) {
    const dpi = changes.dpi;
    if (state.capabilities.dpi?.write !== true || !Array.isArray(dpi) || dpi.length !== state.dpi.length ||
      !dpi.every((value) => Number.isInteger(value) && value >= DPI_LIMITS.min && value <= DPI_LIMITS.max && value % DPI_LIMITS.step === 0)) {
      throw new Error('현재 프로필의 DPI 단계마다 100–12,000 사이의 50 단위 값을 골라 줘.');
    }
    expectedDpi = dpi;
    if (dpi.some((value, stage) => value !== state.dpi[stage])) {
      if (activeIndex === undefined) throw new Error('현재 단계를 확인할 수 없어. 적용할 DPI 단계를 먼저 골라 줘.');
      pending.push({ type: 'dpi', dpi });
    }
  }
  if (Object.hasOwn(changes, 'activeDpi')) {
    if (state.capabilities.dpi?.write !== true || !Number.isInteger(changes.activeDpi) ||
      changes.activeDpi < 0 || changes.activeDpi >= state.dpi.length) throw new Error('사용 가능한 DPI 단계를 골라 줘.');
  }
  if (activeIndex !== state.activeDpiIndex) pending.push({ type: 'activeDpi', index: activeIndex });
  if (Object.hasOwn(changes, 'polling')) {
    const rate = RATE_OPTIONS.indexOf(changes.polling);
    if (state.capabilities.polling?.write !== true || rate < 0) throw new Error('지원하지 않는 폴링률이야.');
    if (changes.polling !== state.polling) pending.push({ type: 'polling', rate });
  }
  if (Object.hasOwn(changes, 'lighting')) {
    const light = changes.lighting;
    if (state.capabilities.lighting?.write !== true || !light || !EDITABLE_LIGHT_MODES.includes(light.mode) ||
      typeof light.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(light.color) ||
      !Number.isInteger(light.brightness) || light.brightness < 0 || light.brightness > 100) {
      throw new Error('지원하는 조명 효과, 색상, 밝기를 골라 줘.');
    }
    const mode = light.mode === 'off' ? lightingPayload[0] : [...LIGHT_MODES].find(([, name]) => name === light.mode)[0];
    const brightness = light.mode === 'off' ? 0 : light.brightness;
    const color = light.mode === 'off' || light.mode === 'spectrum' ? state.lighting.color : light.color.toLowerCase();
    if (mode !== lightingPayload[0] || brightness !== state.lighting.brightness || color !== state.lighting.color) {
      pending.push({ type: 'lighting', mode, brightness, color });
    }
  }
  return { pending, activeIndex, expectedDpi };
}

async function checkResult(handle, command, parameter, selector, data, { responseSelector = selector, compare = true } = {}) {
  const ack = await exchange(handle, packet(command, parameter, selector, data), {
    selector: responseSelector,
    minimum: compare ? data.length : 1,
  });
  if (compare && !ack.subarray(0, data.length).equals(Buffer.from(data))) throw new Error('장치 응답이 요청한 값과 달라.');
}

function selectedProfile(payload) { return payload[6] + 1; }

async function checkProfile(handle, expected) {
  if (selectedProfile(await queryInfo(handle)) !== expected) {
    throw new Error('장치 프로필이 바뀌었어. 현재 프로필 설정을 다시 읽은 뒤 적용해 줘.');
  }
}

async function writeSettings(handle, before, changes) {
  const { state, lightingPayload } = before;
  const { pending, activeIndex, expectedDpi } = planChanges(before, changes);
  if (!pending.length) return state;
  const dpiChange = pending.find((change) => change.type === 'dpi');
  if (dpiChange) {
    const colors = await exchange(handle, packet(QUERY, 4, 3), { minimum: 12 });
    for (const [index, value] of dpiChange.dpi.entries()) {
      if (value === state.dpi[index]) continue;
      const raw = value / DPI_LIMITS.step - 1;
      const params = Buffer.alloc(5);
      params.writeUInt16LE(raw);
      colors.copy(params, 2, index * 3, index * 3 + 3);
      await checkProfile(handle, state.profile);
      await checkResult(handle, SET, 0x31, index, params);
    }
  }
  for (const change of pending) {
    if (change.type === 'dpi') continue;
    await checkProfile(handle, state.profile);
    if (change.type === 'activeDpi') await checkResult(handle, SET, 0x31, 9, [change.index + 1, 0]);
    if (change.type === 'polling') await checkResult(handle, SET, 0x31, 4, [change.rate, 0]);
    if (change.type === 'lighting') {
      const rgb = Buffer.from(change.color.slice(1), 'hex');
      const params = [change.mode, change.brightness, ...rgb, 0, lightingPayload[6], lightingPayload[7]];
      await checkResult(handle, SET, 0x28, 3, params);
    }
  }
  function matches(verified) {
    const badLighting = pending.some(({ type, mode, brightness, color }) => type === 'lighting' &&
      (verified.lighting?.mode !== (brightness ? LIGHT_MODES.get(mode) : 'off') ||
        verified.lighting?.brightness !== brightness || verified.lighting?.color !== color));
    return verified.profile === state.profile && verified.activeDpiIndex === activeIndex &&
      !expectedDpi?.some((value, index) => value !== verified.dpi?.[index]) && !badLighting &&
      (!Object.hasOwn(changes, 'polling') || verified.polling === changes.polling);
  }
  if (!matches((await readState(handle, WIRED)).state)) {
    throw new Error('적용 후 마우스에서 읽은 값이 요청과 달라 저장하지 않았어. 현재 값을 다시 읽어 줘.');
  }
  // Save the already-verified setting values to the normal onboard profiles.
  await checkResult(handle, PROFILE, 3, 0, [], { compare: false });
  const verified = (await readState(handle, WIRED)).state;
  if (!matches(verified)) throw new Error('저장 후 마우스 값이 바뀌었어. 현재 장치 설정을 다시 읽어 줘.');
  return verified;
}

function createDeviceClient(hid, platform = process.platform) {
  async function interfaces() {
    const found = (await hid.devicesAsync()).filter(matchingInterface);
    return [...new Map(found.map((device) => [device.path, device])).values()];
  }

  async function withHandle(device, action) {
    let handle;
    try {
      handle = await hid.HIDAsync.open(device.path);
    } catch (error) {
      throw new Error(platform === 'linux' ? `P522 설정 인터페이스를 열지 못했어. ${SETUP_HINT}` :
        'P522 설정 인터페이스를 열지 못했어. 케이블과 Armoury Crate 연결을 확인해 줘.', { cause: error });
    }
    try { return await action(handle); } finally { await handle.close(); }
  }

  async function resolve(id) {
    const device = (await interfaces()).find((entry) => entry.path === id);
    if (!device) throw new Error(platform === 'linux' ? `P522를 찾지 못했어. ${SETUP_HINT}` : '연결된 P522를 찾지 못했어.');
    return device;
  }

  return {
    async scan() {
      const found = await interfaces();
      const wired = found.filter((device) => device.productId === WIRED);
      const active = wired.length ? wired : [];
      if (!wired.length) {
        for (const receiver of found.filter((device) => device.productId === RECEIVER)) {
          try {
            const info = await withHandle(receiver, queryInfo);
            if (info[4] > 0 && version(info, 10)) active.push(receiver);
          } catch (error) {
            return { devices: [], error: error.message };
          }
        }
      }
      const devices = active.map(({ path, productId }) => ({ id: path, name: DEVICE_NAME, transport: productId === WIRED ? '유선 USB' : '2.4 GHz' }));
      return { devices, ...(platform === 'linux' && !devices.length && !found.length ? { error: SETUP_HINT } : {}) };
    },
    async read(id) {
      const device = await resolve(id);
      return withHandle(device, async (handle) => (await readState(handle, device.productId)).state);
    },
    async apply(id, changes, expectedProfile) {
      if (!Number.isInteger(expectedProfile) || expectedProfile < 1 || expectedProfile > 5) {
        throw new Error('설정을 적용할 장치 프로필을 먼저 읽어 줘.');
      }
      const device = await resolve(id);
      if (device.productId !== WIRED) throw new Error('마우스에 설정을 쓰려면 USB 케이블로 연결해 줘.');
      return withHandle(device, async (handle) => {
        const before = await readState(handle, WIRED);
        if (before.state.profile !== expectedProfile) {
          throw new Error('장치 프로필이 바뀌었어. 현재 프로필 설정을 다시 읽은 뒤 적용해 줘.');
        }
        return writeSettings(handle, before, changes);
      });
    },
  };
}

const api = () => createDeviceClient(require('node-hid'));
module.exports = {
  scan: () => api().scan(),
  read: (id) => api().read(id),
  apply: (id, changes, expectedProfile) => api().apply(id, changes, expectedProfile),
  createDeviceClient,
};
