import { useEffect, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { api, loadToken, saveToken, setUnauthorizedHandler } from './lib/api';
import { isNative } from './lib/config';
import { ME_KEY, readCachedMe } from './lib/cachedMe';
import { takePendingInvite } from './lib/invite';
import { actions, useStore } from './lib/store';
import { connect } from './lib/realtime';
import { closeTopWindow } from './lib/back';
import { preloadSounds } from './lib/fx';
import { logout } from './lib/session';
import { startPush } from './lib/push';
import { startUpdateChecks } from './lib/updater';
import { Onboarding } from './components/Onboarding';
import { InviteOffer } from './components/InviteOffer';
import { Welcome } from './components/Welcome';
import { UpdateDialog } from './components/UpdateDialog';
import { lazyNamed, preloadLazyViews } from './lib/lazy';

// Ссылку /@ник запоминаем сразу — даже если сначала придётся войти
takePendingInvite();

const WELCOME_KEY = 'glow:welcome';

/** Заставка: пока грузится приложение (и пока подгружается карта) */
function Splash() {
  return (
    <div className="h-full flex items-center justify-center bg-night">
      <img src="./mascot/wave.webp" alt="" className="w-28 h-28 animate-bounce" draggable={false} />
    </div>
  );
}

// Карта и весь главный экран грузятся отдельным куском: экран входа открывается без MapLibre
const Home = lazyNamed(() => import('./components/Home'), 'Home', <Splash />);

export default function App() {
  const me = useStore((s) => s.me);
  // Заставка нужна, только если нечем нарисовать главный экран: при сохранённом профиле он открывается сразу (см. main.tsx)
  const [booting, setBooting] = useState(() => !!loadToken() && !useStore.getState().me);
  const [welcome, setWelcome] = useState(() => {
    try {
      return localStorage.getItem(WELCOME_KEY) === 'pending';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (isNative) {
      void StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
      void StatusBar.setBackgroundColor({ color: '#000000' }).catch(() => undefined);
    }

    const token = loadToken();
    if (!token) return;
    // Вернувшийся пользователь сразу попадёт на карту: тянем её кусок параллельно с проверкой токена
    void import('./components/Home');
    // Профиль уже есть из прошлого запуска — сокет открываем не дожидаясь ответа сервера
    if (useStore.getState().me) connect(token);
    api
      .me()
      .then(({ user }) => {
        useStore.setState({ me: user });
        connect(token);
      })
      .catch((e) => {
        // Сервер недоступен — всё равно пускаем внутрь, переподключимся позже
        if (e.status === 401) logout();
        else {
          const cached = useStore.getState().me ?? readCachedMe();
          if (cached) {
            useStore.setState({ me: cached });
            connect(token);
          }
        }
      })
      .finally(() => setBooting(false));
  }, []);

  useEffect(() => {
    const t = window.setTimeout(preloadSounds, 2000);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (me) localStorage.setItem(ME_KEY, JSON.stringify(me));
  }, [me]);

  // Вошли в аккаунт: просим разрешение на уведомления и включаем push; раз в несколько часов ищем новую версию
  const signedIn = !!me;
  useEffect(() => {
    if (signedIn) void startPush();
  }, [signedIn]);
  useEffect(() => {
    startUpdateChecks();
  }, []);

  // Кнопка «назад» на Android: закрыть чат → вернуться на карту → свернуть приложение
  useEffect(() => {
    if (!isNative) return;
    const sub = CapApp.addListener('backButton', () => {
      const s = useStore.getState();
      if (closeTopWindow()) return;
      if (s.chatWith) actions.openChat(null);
      else if (s.tab !== 'map') actions.setTab('map');
      else if (s.selectedFriend) actions.selectFriend(null);
      else void CapApp.minimizeApp();
    });
    return () => void sub.then((h) => h.remove());
  }, []);

  const finishWelcome = () => {
    try {
      localStorage.removeItem(WELCOME_KEY);
    } catch {
      /* хранилище недоступно */
    }
    setWelcome(false);
  };

  // Вошли — в простое подгружаем шторки (профиль, настройки, подарки), чтобы первое открытие не ждало сеть
  useEffect(() => {
    if (!signedIn) return;
    const t = window.setTimeout(preloadLazyViews, 2500);
    return () => window.clearTimeout(t);
  }, [signedIn]);

  if (booting) {
    return <Splash />;
  }

  if (!me) {
    return (
      <Onboarding
        onDone={(token, user, isNew) => {
          saveToken(token);
          if (isNew) {
            try {
              localStorage.setItem(WELCOME_KEY, 'pending');
            } catch {
              /* хранилище недоступно */
            }
            setWelcome(true);
          }
          useStore.setState({ me: user });
          connect(token);
        }}
      />
    );
  }

  return (
    <>
      <Home />
      <AnimatePresence>{welcome && <Welcome key="welcome" onDone={finishWelcome} />}</AnimatePresence>
      {!welcome && <InviteOffer />}
      <UpdateDialog />
    </>
  );
}
