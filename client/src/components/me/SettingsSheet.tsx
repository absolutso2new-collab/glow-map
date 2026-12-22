import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { BatteryCharging, Download, Ghost, LogOut, MapPin, Volume2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { APP_ICONS, currentIcon, pinAppIcon, setAppIcon } from '@/lib/appIcon';
import { assetFallback, isNative } from '@/lib/config';
import { play } from '@/lib/fx';
import { PLACE_KINDS, placeIcon, placeLocal, syncPlaces } from '@/lib/places';
import { clearManualLocation } from '@/lib/geo';
import { canSelfUpdate, checkForUpdate } from '@/lib/updater';
import { logout } from '@/lib/session';
import { actions, useStore } from '@/lib/store';
import { Sheet } from '../ui/Sheet';
import { DesignTab } from './DesignTab';
import { bgLocationAvailable, bgLocationEnabled, bgLocationStatus, requestAlwaysLocation, setBgLocationEnabled } from '@/lib/bgLocation';

export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const me = useStore((s) => s.me)!;
  const soundOn = useStore((s) => s.soundOn);
  const source = useStore((s) => s.locationSource);
  const [tab, setTab] = useState<'main' | 'design'>('main');
  const toggleGhost = async () => {
    try {
      const { user } = await api.updateMe({ ghost: !me.ghost });
      useStore.setState({ me: user });
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };

  return (
    <Sheet title="настройки" onClose={onClose} size="full">
      <div className="px-5 pb-4">
        <div className="mb-3 grid grid-cols-2 gap-1 p-1 rounded-[20px] bg-white/[0.06]" role="tablist">
          {(['main', 'design'] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => {
                setTab(t);
                play('tap', 0.3);
              }}
              className={`h-10 rounded-[16px] text-[15px] font-extrabold transition-colors ${tab === t ? 'bg-white text-black' : 'text-white/60 hover:text-white'}`}
            >
              {t === 'main' ? 'основное' : 'дизайн'}
            </button>
          ))}
        </div>

        {tab === 'design' ? (
          <DesignTab />
        ) : (
          <>
            <Item icon={<Ghost className="w-7 h-7" />} title="невидимка" sub={me.ghost ? 'друзья не видят, где ты, твои места и когда ты в сети' : 'друзья видят тебя на карте'} onClick={() => void toggleGhost()} right={<Toggle on={me.ghost} />} />
            <Item icon={<Volume2 className="w-7 h-7" />} title="звуки" sub="стикеры, бампы, сообщения" onClick={() => actions.setSound(!soundOn)} right={<Toggle on={soundOn} />} />
            <Item
              icon={<MapPin className="w-7 h-7" />}
              title="моё местоположение"
              sub={`${source === 'gps' ? 'по GPS' : source === 'manual' ? 'поставлено вручную' : source === 'ip' ? 'примерно, по интернету' : 'определяем…'} · поставить точку на карте`}
              onClick={() => {
                onClose();
                window.dispatchEvent(new Event('glow:relocate'));
              }}
            />
            {source === 'manual' && (
              <button
                onClick={() => {
                  clearManualLocation();
                  window.location.reload();
                }}
                className="ml-[52px] mb-2 text-sm font-extrabold text-glow"
              >
                вернуть автоматическое определение
              </button>
            )}

            {bgLocationAvailable && <BackgroundRow />}
            <MyPlaces />
            <IconPicker />

            {canSelfUpdate && <UpdateRow onFound={onClose} />}

            <button onClick={logout} className="mt-6 flex items-center gap-3 text-[19px] font-extrabold text-mute">
              <LogOut className="w-6 h-6" /> выйти
            </button>
            <LogoutEverywhere />
            <DeleteAccount />
            <p className="mt-8 text-sm font-extrabold text-white/25">glow {__APP_VERSION__}</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** Android: друзья видят тебя, даже когда Glow свёрнут. Батарею бережёт сама служба (см. LocationService) */
function BackgroundRow() {
  const [on, setOn] = useState(bgLocationEnabled());
  const [always, setAlways] = useState(true);
  useEffect(() => {
    const check = () => void bgLocationStatus().then((s) => setAlways(s.always));
    check();
    // Из системных настроек возвращаемся сюда же — перепроверяем разрешение
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, []);
  const toggle = async () => {
    const next = !on;
    setOn(next);
    await setBgLocationEnabled(next);
    window.dispatchEvent(new Event('glow:location-restart'));
  };
  return (
    <>
      <Item
        icon={<BatteryCharging className="w-7 h-7" />}
        title="работа в фоне"
        sub={on ? 'друзья видят тебя, даже когда Glow закрыт · заряд бережём' : 'точка обновляется, только пока Glow открыт'}
        onClick={() => void toggle()}
        right={<Toggle on={on} />}
      />
      {on && !always && (
        <button onClick={() => void requestAlwaysLocation()} className="ml-[52px] mb-2 text-left text-sm font-extrabold text-glow">
          разрешить геопозицию «всегда» — тогда Glow не пропадёт с карты после перезагрузки телефона
        </button>
      )}
    </>
  );
}

/** Проверка обновлений вручную: если вышла новая версия, откроется окно обновления */
function UpdateRow({ onFound }: { onFound: () => void }) {
  const [state, setState] = useState<'idle' | 'checking' | 'none' | 'error'>('idle');
  const check = async () => {
    setState('checking');
    const r = await checkForUpdate(true);
    if (r === 'found') onFound();
    else setState(r);
  };
  return (
    <div className="mt-6">
      <Item
        icon={<Download className="w-7 h-7" />}
        title="обновления"
        sub={state === 'checking' ? 'проверяем…' : state === 'none' ? 'у тебя последняя версия' : state === 'error' ? 'не получилось проверить, попробуй позже' : 'проверить, вышла ли новая версия'}
        onClick={() => void check()}
      />
    </div>
  );
}

function Item({ icon, title, sub, onClick, right }: { icon: React.ReactNode; title: string; sub: string; onClick: () => void; right?: React.ReactNode }) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-4 py-3.5 text-left">
      <span className="shrink-0">{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block text-[19px] font-extrabold">{title}</span>
        <span className="block text-sm font-bold text-mute">{sub}</span>
      </span>
      {right}
    </button>
  );
}

function Toggle({ on }: { on: boolean }) {
  return (
    <span className={`w-14 h-8 shrink-0 rounded-full p-1 transition-colors ${on ? 'bg-gradient-to-r from-glow-a to-glow-b' : 'bg-white/15'}`}>
      <motion.span layout className={`block w-6 h-6 rounded-full bg-white shadow ${on ? 'ml-auto' : ''}`} />
    </span>
  );
}

/** Выйти на всех устройствах: если телефон потерян или кто-то узнал пароль. Это устройство тоже выйдет */
function LogoutEverywhere() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await api.logoutAll();
      logout();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mt-5 block text-[19px] font-extrabold text-mute">
        выйти на всех устройствах
      </button>
    );
  }

  return (
    <div className="mt-5 p-4 rounded-[26px] bg-white/[0.06] border border-white/15">
      <p className="font-extrabold">выйти на всех устройствах?</p>
      <p className="text-sm font-bold text-white/70 mt-1">Glow закроется на всех телефонах и компьютерах, где ты входил(а), и здесь тоже. Чтобы вернуться, понадобятся ник и пароль.</p>
      {error && <p className="text-sm font-bold text-pink mt-2">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button onClick={() => setOpen(false)} className="flex-1 h-12 rounded-[20px] bg-white/10 font-extrabold">
          отмена
        </button>
        <button onClick={() => void confirm()} disabled={busy} className="flex-1 h-12 rounded-[20px] bg-white text-black font-extrabold disabled:opacity-50">
          {busy ? 'выходим…' : 'выйти везде'}
        </button>
      </div>
    </div>
  );
}

function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const confirm = async () => {
    setBusy(true);
    setError('');
    try {
      await api.deleteAccount(password);
      logout();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mt-5 block text-[19px] font-extrabold text-mute">
        удалить аккаунт
      </button>
    );
  }

  return (
    <div className="mt-5 p-4 rounded-[26px] bg-pink/10 border border-pink/30">
      <p className="font-extrabold text-pink">удалить аккаунт навсегда?</p>
      <p className="text-sm font-bold text-white/70 mt-1">Пропадут профиль, друзья, звёзды, стикеры и вся переписка. Вернуть будет нельзя. Введи пароль, чтобы подтвердить.</p>
      <input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="пароль"
        className="mt-3 w-full h-12 px-4 rounded-[20px] bg-black/40 font-bold outline-none border-2 border-transparent focus:border-pink"
      />
      {error && <p className="text-sm font-bold text-pink mt-2">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button onClick={() => setOpen(false)} className="flex-1 h-12 rounded-[20px] bg-white/10 font-extrabold">
          отмена
        </button>
        <button onClick={() => void confirm()} disabled={!password || busy} className="flex-1 h-12 rounded-[20px] bg-pink text-black font-extrabold disabled:opacity-50">
          {busy ? 'удаляем…' : 'удалить'}
        </button>
      </div>
    </div>
  );
}

/** Мои места: где отмечены дом, работа… — можно удалить */
function MyPlaces() {
  const me = useStore((s) => s.me)!;
  const places = useStore((s) => s.places.filter((p) => p.userId === me.id));
  const remove = async (kind: string) => {
    try {
      await api.removePlace(kind);
      await syncPlaces();
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };
  return (
    <div className="py-3">
      <p className="text-[19px] font-extrabold">мои места</p>
      <p className="text-sm font-bold text-mute">зажми точку на карте и выбери «дом», «работа»… — друзья увидят, когда ты там</p>
      {places.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {places.map((p) => (
            <span key={p.kind} className="flex items-center gap-1.5 pl-1 pr-1 h-11 rounded-[18px] bg-[#232325]">
              <img src={placeIcon(p.kind)} data-local={placeLocal(p.kind)} onError={assetFallback} alt="" className="w-9 h-9" draggable={false} />
              <span className="font-extrabold text-[14px]">{PLACE_KINDS.find((k) => k.kind === p.kind)?.name ?? p.kind}</span>
              <button onClick={() => void remove(p.kind)} className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center" aria-label="Удалить место">
                <X className="w-4 h-4" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Иконка приложения: на телефоне — на рабочем столе, на ПК — у окна, в браузере — у вкладки */
function IconPicker() {
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    void currentIcon().then(setCurrent);
  }, []);
  const pick = async (id: string) => {
    try {
      await setAppIcon(id);
      setCurrent(id);
      play('pop', 0.5);
      // Android: иконка меняется, когда приложение свёрнуто; прежний значок на рабочем столе у части телефонов пропадает —
      // по нажатию на уведомление закрепляем новый, он не зависит от смен иконки
      if (isNative) actions.toast({ text: 'Иконка сменится, когда свернёшь приложение. Нажми, чтобы добавить значок на главный экран', icon: '✨', onTap: () => void pinAppIcon(id) });
      else actions.toast({ text: 'Иконка сменена', icon: '✨' });
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };
  return (
    <div className="py-3">
      <p className="text-[19px] font-extrabold">иконка приложения</p>
      <div className="mt-3 grid grid-cols-5 gap-2.5">
        {APP_ICONS.map((i) => (
          <button key={i.id} onClick={() => void pick(i.id)} className="flex flex-col items-center gap-1" aria-pressed={current === i.id} aria-label={`Иконка «${i.name}»`}>
            <span className={`rounded-[18px] p-[3px] ${current === i.id ? 'bg-gradient-to-b from-glow-a to-glow-b' : ''}`}>
              <img src={`./app-icons/${i.id}.png`} alt="" className="w-14 h-14 rounded-[15px]" draggable={false} />
            </span>
            <span className={`text-[11px] font-extrabold ${current === i.id ? 'text-white' : 'text-mute'}`}>{i.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
