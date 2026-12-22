import { api, saveToken } from './api';
import { stopLocation } from './geo';
import { shutdownBgLocation } from './bgLocation';
import { stopPush } from './push';
import { disconnect } from './realtime';
import { actions } from './store';

export function logout() {
  stopPush();
  void api.logout().catch(() => undefined);
  saveToken(null);
  try {
    localStorage.removeItem('glow:me');
  } catch {
    /* хранилище недоступно */
  }
  disconnect();
  stopLocation();
  // Фоновая служба Android больше не должна слать точки от имени этого аккаунта
  void shutdownBgLocation();
  actions.reset();
}
