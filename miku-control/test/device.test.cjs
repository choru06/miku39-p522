'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createDeviceClient } = require('../device.cjs');

const wired = { path: 'p522-wired', vendorId: 0x0b05, productId: 0x1c59, usagePage: 0xff01, usage: 1 };
const receiver = { ...wired, path: 'p522-rf', productId: 0x1c5a };

function fixture({ devices = [wired, receiver], switchBeforeWrite = false, readbackMismatch = false, corruptAfterSave = false,
  count = 4 } = {}) {
  const reports = [];
  const dpis = [7, 15, 31, 63];
  const lighting = Buffer.from([0, 50, 46, 217, 195, 0, 0, 0, 0]);
  const dpiColors = Buffer.from('ff0000c100ff003dff31ff00', 'hex');
  let profile = 0;
  let active = 2;
  let rate = 3;
  let versionReads = 0;
  let writes = 0;
  let closed = 0;
  let reply;

  function respond(request, path) {
    const result = Buffer.from(request.subarray(1));
    const cmd = result[0];
    const group = result[1];
    const sub = result.readUInt16LE(2);
    if (cmd === 0x12) {
      if (group === 0) {
        const info = Buffer.from(path === receiver.path ? '0200010000000000000000000000' : '0400010005070003ffff00000000', 'hex');
        versionReads += 1;
        if (switchBeforeWrite && versionReads === 3) profile = 1;
        info[6] = profile;
        if (path !== receiver.path) info[7] = active + 1;
        info.copy(result, 4);
      } else if (group === 3) {
        result.writeUInt16LE(0, 2);
        lighting.copy(result, 4);
      } else if (group === 4 && sub === 0) {
        result[12] = rate;
        result.writeUInt16LE(count, 14);
      } else if (group === 4 && sub === 2) {
        dpis.forEach((value, slot) => {
          result.writeUInt16LE(value, 4 + 4 * slot);
          result.writeUInt16LE(value, 6 + 4 * slot);
        });
      } else if (group === 4 && sub === 3) {
        dpiColors.copy(result, 4);
      }
    } else {
      writes += 1;
      if (cmd === 0x50 && corruptAfterSave) rate = 0;
      if (cmd === 0x51 && group === 0x31 && sub < 4 && !readbackMismatch) dpis[sub] = result.readUInt16LE(4);
      if (cmd === 0x51 && group === 0x31 && sub === 4) rate = result[4];
      if (cmd === 0x51 && group === 0x31 && sub === 9) active = result[4] - 1;
      if (cmd === 0x51 && group === 0x28) result.copy(lighting, 0, 4, 12);
    }
    return result;
  }

  const client = createDeviceClient({
    devicesAsync: async () => devices,
    HIDAsync: { open: async (path) => ({
      write: async (request) => {
        assert.equal(request.length, 65);
        assert.equal(request[0], 0);
        reports.push(Buffer.from(request));
        reply = respond(request, path);
        return request.length;
      },
      read: async () => reply,
      close: async () => { closed += 1; },
    }) },
  });
  return { client, reports, writes: () => writes, closed: () => closed };
}

test('finds only the settings interface and prioritizes the wired mouse', async () => {
  const { client } = fixture({ devices: [receiver, { ...wired, path: 'standard input', usagePage: 1 }, wired,
    { ...wired, path: 'bootloader', productId: 0x1c5d }] });
  const result = await client.scan();
  assert.deepEqual(result.devices.map(({ id }) => id), [wired.path]);
  await assert.rejects(client.read('bootloader'), /P522/);
});

test('a receiver with no paired mouse response is not listed as an attached mouse', async () => {
  const { client, writes, closed } = fixture({ devices: [receiver] });
  assert.deepEqual(await client.scan(), { devices: [] });
  assert.equal(writes(), 0);
  assert.equal(closed(), 1);
});

test('decodes P522 version, profile, active DPI, polling and uniform lighting', async () => {
  const { client, writes } = fixture();
  const state = await client.read(wired.path);
  assert.equal(state.firmware, '1.00.04');
  assert.equal(state.profile, 1);
  assert.deepEqual(state.dpi, [400, 800, 1600, 3200]);
  assert.equal(state.activeDpiIndex, 2);
  assert.equal(state.activeDpi, 1600);
  assert.equal(state.polling, 1000);
  assert.deepEqual(state.lighting, { mode: 'static', color: '#2ed9c3', brightness: 50 });
  assert.equal(writes(), 0);
});

test('writes selected settings, preserves DPI color, checks and commits normal profile', async () => {
  const { client, reports, writes } = fixture();
  const state = await client.apply(wired.path, {
    dpi: [400, 800, 1650, 3200], activeDpi: 1, polling: 500,
    lighting: { mode: 'static', color: '#11AA00', brightness: 40 },
  }, 1);
  assert.equal(writes(), 5);
  const settingPackets = reports.filter((report) => report[1] === 0x51 || report[1] === 0x50);
  assert.deepEqual(settingPackets[0].subarray(1, 10), Buffer.from('513102002000003dff', 'hex'));
  assert.deepEqual(settingPackets[4].subarray(1, 5), Buffer.from('50030000', 'hex'));
  assert.equal(state.activeDpi, 800);
  assert.equal(state.polling, 500);
  assert.deepEqual(state.lighting, { mode: 'static', color: '#11aa00', brightness: 40 });
});

test('validates every change before issuing any setting packet', async () => {
  const { client, writes } = fixture();
  await assert.rejects(client.apply(wired.path, { dpi: [400, 800, 1650, 3200], polling: 123 }, 1), /폴링률/);
  await assert.rejects(client.apply(wired.path, { dpi: [400, 800, 1650, 3200] }, 2), /프로필/);
  assert.equal(writes(), 0);
});

test('allows correction of a stale active stage through explicit selection', async () => {
  const { client, writes } = fixture({ count: 2 });
  assert.equal((await client.read(wired.path)).activeDpi, undefined);
  await assert.rejects(client.apply(wired.path, { dpi: [400, 850] }, 1), /DPI 단계/);
  assert.equal(writes(), 0);
  const state = await client.apply(wired.path, { dpi: [400, 850], activeDpi: 1 }, 1);
  assert.equal(state.activeDpi, 850);
});

test('checks live profile immediately before writing', async () => {
  const { client, writes } = fixture({ switchBeforeWrite: true });
  await assert.rejects(client.apply(wired.path, { polling: 500 }, 1), /프로필/);
  assert.equal(writes(), 0);
});

test('does not commit when the values read before save do not match', async () => {
  const { client, reports, writes } = fixture({ readbackMismatch: true });
  await assert.rejects(client.apply(wired.path, { dpi: [400, 800, 1650, 3200] }, 1), /저장하지 않았어/);
  assert.equal(writes(), 1);
  assert.equal(reports.some((report) => report[1] === 0x50), false);
});

test('does not report success when the values read after save do not match', async () => {
  const { client } = fixture({ corruptAfterSave: true });
  await assert.rejects(client.apply(wired.path, { polling: 500 }, 1), /저장 후/);
});
