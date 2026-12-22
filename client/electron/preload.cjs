// Мостик для страницы: иконка окна, обновление, точка от Windows и зашифрованный токен — больше ничего из Node наружу не отдаём
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('glowDesktop', {
  setIcon: (name) => ipcRenderer.invoke('glow:set-icon', String(name)),
  getIcon: () => ipcRenderer.invoke('glow:get-icon'),
  installUpdate: (url, version) => ipcRenderer.invoke('glow:install-update', String(url), String(version)),
  winLocation: () => ipcRenderer.invoke('glow:win-location'),
  tokenGet: () => ipcRenderer.invoke('glow:token-get'),
  tokenSet: (token) => ipcRenderer.invoke('glow:token-set', token == null ? null : String(token)),
  onUpdateProgress: (cb) => {
    const handler = (_e, p) => cb(p);
    ipcRenderer.on('glow:update-progress', handler);
    return () => ipcRenderer.removeListener('glow:update-progress', handler);
  }
});
