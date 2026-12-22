// Профиль, сохранённый при прошлом запуске: вернувшийся человек видит главный экран сразу,
// не дожидаясь ответа сервера (токен при этом проверяется параллельно, и недействительный всё равно разлогинит).
import type { Me } from './types';

export const ME_KEY = 'glow:me';

export function readCachedMe(): Me | null {
  try {
    const raw = localStorage.getItem(ME_KEY);
    if (!raw) return null;
    const me = JSON.parse(raw) as Partial<Me> | null;
    return me && typeof me.id === 'string' && typeof me.username === 'string' && typeof me.name === 'string' ? (me as Me) : null;
  } catch {
    return null;
  }
}
