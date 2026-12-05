'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('miku', Object.freeze({
  scan: () => ipcRenderer.invoke('miku:scan'),
  read: (deviceId) => ipcRenderer.invoke('miku:read', deviceId),
  apply: (deviceId, settings, expectedProfile) => ipcRenderer.invoke('miku:apply', deviceId, settings, expectedProfile),
  loadPresets: () => ipcRenderer.invoke('miku:loadPresets'),
  savePresets: (presets) => ipcRenderer.invoke('miku:savePresets', presets),
}));
