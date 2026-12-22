import { getServer } from './config';

const KEY = 'glow:invite';
const NICK_PATH = /^\/@([a-z0-9_.]{3,20})\/?$/i;

/** Ссылка-приглашение: по ней веб-версия сразу предлагает добавить тебя в друзья */
export function inviteLink(username: string) {
  const base = (getServer() || 'http://localhost:3000').replace(/\/+$/, '');
  return `${base}/@${username}`;
}

/** Если приложение открыли по ссылке /@ник — запоминаем ник и убираем его из адреса */
export function takePendingInvite(): string | null {
  try {
    const m = NICK_PATH.exec(window.location.pathname);
    if (m) {
      sessionStorage.setItem(KEY, m[1].toLowerCase());
      window.history.replaceState(null, '', '/' + window.location.search);
    }
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function clearPendingInvite() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* хранилище недоступно */
  }
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
