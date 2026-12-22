import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import maplibregl from 'maplibre-gl';
import { Crosshair, Ghost, MapPin, Users, WifiOff, X } from 'lucide-react';
import { api } from '@/lib/api';
import { assetFallback } from '@/lib/config';
import { PLACE_KINDS, placeIcon, placeLocal, syncPlaces } from '@/lib/places';
import { buzz, play } from '@/lib/fx';
import { setManualLocation, setMapScreen, startLocation, stopLocation } from '@/lib/geo';
import { sendLocation, setMapWatching, syncAll } from '@/lib/realtime';
import { actions, useStore } from '@/lib/store';
import type { Location } from '@/lib/types';
import { ChatView } from './chat/ChatView';
import { FriendSheet } from './FriendSheet';
import { CityHeader } from './map/CityHeader';
import { MapView } from './map/MapView';
import { flyTo, framePadding, mapRef } from './map/mapRef';
import { Toasts } from './Overlays';
import { ChatsPage } from './pages/ChatsPage';
import { FriendsPage } from './pages/FriendsPage';
import { MarketPage } from './pages/MarketPage';
import { MePage } from './pages/MePage';
import { TabBar } from './TabBar';
import { useIsDesktop } from './ui/Page';
import { useGlass } from '@/lib/liquidGlass';

// Точку по IP друзьям не отправляем — она бывает за сотни километров (VPN, провайдер)
const onLocation = (loc: Location) => {
  if (useStore.getState().locationSource !== 'ip') sendLocation(loc);
};

export function Home() {
  const tab = useStore((s) => s.tab);
  const chatWith = useStore((s) => s.chatWith);
  const selected = useStore((s) => s.selectedFriend);
  const conn = useStore((s) => s.conn);
  const me = useStore((s) => s.me)!;
  const source = useStore((s) => s.locationSource);
  const desktop = useIsDesktop();

  const [pinPrompt, setPinPrompt] = useState<{ lat: number; lng: number; x: number; y: number } | null>(null);
  const [relocating, setRelocating] = useState(false);

  useEffect(() => {
    void syncAll();
    void startLocation(onLocation);
    // Браузер/ПК: просим разрешение на системные уведомления при первом клике
    const askNotify = () => {
      if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
    };
    window.addEventListener('pointerdown', askNotify, { once: true });
    const relocate = () => {
      actions.setTab('map');
      setRelocating(true);
    };
    window.addEventListener('glow:relocate', relocate);
    // В настройках включили или выключили работу в фоне — перезапускаем источник точек
    const restart = () => void startLocation(onLocation);
    window.addEventListener('glow:location-restart', restart);
    return () => {
      window.removeEventListener('glow:location-restart', restart);
      stopLocation();
      window.removeEventListener('pointerdown', askNotify);
      window.removeEventListener('glow:relocate', relocate);
    };
  }, []);

  // Карта на экране: сервер получает watch-аренду, а GPS на телефоне переходит в быстрый/экономный режим.
  // Чаты, маркет, друзья и профиль наблюдателями не считаются (опрос не чаще раза в 45 секунд).
  useEffect(() => {
    const mapVisible = desktop || tab === 'map';
    setMapScreen(mapVisible);
    setMapWatching(mapVisible);
  }, [tab, desktop]);

  useEffect(
    () => () => {
      setMapWatching(false);
      setMapScreen(false);
    },
    []
  );

  // Режим «поставь себя на карту»
  useEffect(() => {
    const map = mapRef.current;
    if (!relocating || !map) return;
    const handler = (e: maplibregl.MapMouseEvent) => {
      setManualLocation(e.lngLat.lat, e.lngLat.lng, onLocation);
      setRelocating(false);
      play('pop', 0.5);
      buzz('success');
      actions.toast({ text: 'Точка сохранена — друзья видят тебя здесь', icon: '📍' });
    };
    map.once('click', handler);
    map.getCanvas().style.cursor = 'crosshair';
    return () => {
      map.off('click', handler);
      map.getCanvas().style.cursor = '';
    };
  }, [relocating]);

  // Точка и друзья нужны только по нажатию кнопок — читаем их в тот момент, а не подписываемся: иначе весь главный экран
  // перерисовывался бы при каждой точке GPS и каждой точке каждого друга
  const centerMe = () => {
    const myLocation = useStore.getState().myLocation;
    if (!myLocation) {
      actions.toast({ text: 'Ещё определяем, где ты…', icon: '📡' });
      return;
    }
    flyTo(myLocation.lat, myLocation.lng, 16);
  };

  const showAll = () => {
    const map = mapRef.current;
    const { myLocation, friends } = useStore.getState();
    const pts = [myLocation, ...Object.values(friends).map((f) => f.location)].filter(Boolean) as Location[];
    if (!map || pts.length === 0) return;
    if (pts.length === 1) return flyTo(pts[0].lat, pts[0].lng, 15);
    const b = new maplibregl.LngLatBounds();
    pts.forEach((p) => b.extend([p.lng, p.lat]));
    map.fitBounds(b, { padding: framePadding(), maxZoom: 16, duration: 1200 });
  };

  const markPlace = async (kind: string, name: string) => {
    if (!pinPrompt) return;
    const { lat, lng } = pinPrompt;
    setPinPrompt(null);
    try {
      await api.setPlace(kind, lat, lng);
      await syncPlaces();
      play('pop', 0.5);
      buzz('success');
      actions.toast({ text: `Отмечено: ${name}. Друзья увидят это место`, icon: '📍' });
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };

  const toggleGhost = async () => {
    buzz('medium');
    try {
      const { user } = await api.updateMe({ ghost: !me.ghost });
      useStore.setState({ me: user });
      actions.toast({ text: user.ghost ? 'Ты невидимка — друзья тебя не видят' : 'Друзья снова видят тебя на карте', icon: user.ghost ? '👻' : '📍' });
    } catch (e) {
      actions.toast({ text: (e as Error).message, icon: '⚠️' });
    }
  };

  const onMap = tab === 'map';
  // На ПК карта видна и рядом с открытой страницей
  const mapControls = onMap;

  return (
    <div className="relative h-full w-full overflow-hidden bg-night">
      <MapView onLongPress={(lat, lng, x, y) => setPinPrompt({ lat, lng, x, y })} hidden={!desktop && !onMap} />

      {onMap && <CityHeader />}

      {/* Кнопки карты: справа сверху и справа снизу */}
      {mapControls && (
        <>
          <div className="absolute right-4 z-10 flex flex-col gap-3" style={{ top: 'calc(var(--safe-top) + 18px)' }}>
            <MapButton label="Показать всех" onClick={showAll}>
              <Users className="w-6 h-6" />
            </MapButton>
            <MapButton label={me.ghost ? 'Выключить невидимку' : 'Невидимка'} onClick={() => void toggleGhost()} active={me.ghost}>
              <Ghost className="w-6 h-6" />
            </MapButton>
          </div>
          <div className="absolute right-4 z-10" style={{ bottom: desktop ? 'calc(var(--safe-bottom) + 100px)' : 'calc(var(--safe-bottom) + 92px)' }}>
            <MapButton label="Где я" onClick={centerMe} light>
              <Crosshair className="w-6 h-6" />
            </MapButton>
          </div>
        </>
      )}

      {/* Статусы — над навигацией */}
      <div
        className="absolute z-20 flex flex-col items-center gap-2 px-3 pointer-events-none"
        style={{ left: 0, right: 0, bottom: desktop ? 'calc(var(--safe-bottom) + 100px)' : 'calc(var(--safe-bottom) + 92px)' }}
      >
        <AnimatePresence>
          {conn !== 'online' && (
            <Banner key="conn" onClick={() => actions.setTab('me')}>
              <WifiOff className="w-4 h-4" />
              {conn === 'connecting' ? 'подключаемся к серверу…' : 'нет связи с сервером · проверить адрес'}
            </Banner>
          )}
          {onMap && source === 'ip' && !relocating && (
            <Banner key="ip" tone="glow" onClick={() => setRelocating(true)}>
              <MapPin className="w-4 h-4" /> друзья тебя пока не видят · отметь, где ты
            </Banner>
          )}
          {relocating && (
            <Banner key="reloc" tone="glow">
              нажми на карту там, где ты сейчас
              <button onClick={() => setRelocating(false)} className="w-7 h-7 -mr-2 rounded-full bg-black/15 flex items-center justify-center" aria-label="Отмена">
                <X className="w-4 h-4" />
              </button>
            </Banner>
          )}
        </AnimatePresence>
      </div>

      {/* Долгое нажатие — «я здесь» и «это моё место» */}
      <AnimatePresence>
        {pinPrompt && (
          // Позиция — обёрткой: transform внутреннего блока занят анимацией
          // Меню ~380px: если над точкой места мало — открываем вниз
          <div
            key="pin-prompt"
            className={`absolute z-30 -translate-x-1/2 ${pinPrompt.y > 400 ? '-translate-y-full' : ''}`}
            style={{ left: Math.min(Math.max(pinPrompt.x, 170), window.innerWidth - 170), top: pinPrompt.y > 400 ? pinPrompt.y - 8 : pinPrompt.y + 8 }}
          >
            <motion.div
              initial={{ scale: 0.6, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.6, opacity: 0, y: 10 }}
              className="w-[320px] p-3 rounded-[26px] bg-[#141419]/[0.98] text-white shadow-float border border-white/[0.07]"
            >
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setManualLocation(pinPrompt.lat, pinPrompt.lng, onLocation);
                    setPinPrompt(null);
                    play('pop', 0.5);
                    buzz('success');
                  }}
                  className="btn-glow flex-1 flex items-center justify-center gap-1.5 h-11 text-sm"
                >
                  <MapPin className="w-4 h-4" /> я здесь
                </button>
                <button onClick={() => setPinPrompt(null)} className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center" aria-label="Закрыть">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="mt-3 mb-1.5 text-[12px] font-extrabold text-mute text-center">или отметь, что это за место</p>
              <div className="grid grid-cols-3 gap-1.5">
                {PLACE_KINDS.map((k) => (
                  <button
                    key={k.kind}
                    onClick={() => void markPlace(k.kind, k.name)}
                    className="flex flex-col items-center gap-0.5 py-1.5 rounded-[16px] hover:bg-white/[0.07] active:bg-white/10"
                  >
                    <img src={placeIcon(k.kind)} data-local={placeLocal(k.kind)} onError={assetFallback} alt="" className="w-11 h-11" draggable={false} />
                    <span className="text-[12px] font-extrabold">{k.name}</span>
                  </button>
                ))}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <AnimatePresence>{selected && mapControls && <FriendSheet key={selected} id={selected} />}</AnimatePresence>

      <AnimatePresence mode="wait">
        {tab === 'friends' && <FriendsPage key="friends" />}
        {tab === 'chats' && !chatWith && <ChatsPage key="chats" />}
        {tab === 'chats' && chatWith && <ChatView key={`chat-${chatWith}`} friendId={chatWith} />}
        {tab === 'market' && <MarketPage key="market" />}
        {tab === 'me' && <MePage key="me" />}
      </AnimatePresence>

      {/* На телефоне шторка друга занимает низ экрана — навигацию прячем, как в Blink */}
      {!chatWith && !(selected && mapControls) && <TabBar />}

      <Toasts />
    </div>
  );
}

function MapButton({ label, onClick, children, active, light }: { label: string; onClick: () => void; children: React.ReactNode; active?: boolean; light?: boolean }) {
  const glass = useGlass<HTMLButtonElement>();
  const plain = !active && !light;
  return (
    <motion.button
      ref={plain ? glass : undefined}
      whileTap={{ scale: 0.88 }}
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={`relative w-[52px] h-[52px] rounded-full shadow-float flex items-center justify-center transition-colors ${
        active ? 'btn-glow !rounded-full' : light ? 'bg-white text-black' : 'glass bg-[#141419]/[0.96] text-white border border-white/[0.07]'
      }`}
    >
      {children}
    </motion.button>
  );
}

function Banner({ children, onClick, tone }: { children: React.ReactNode; onClick?: () => void; tone?: 'glow' }) {
  return (
    <motion.button
      initial={{ y: 16, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 16, opacity: 0 }}
      onClick={onClick}
      className={`pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-extrabold shadow-float ${
        tone === 'glow' ? 'bg-gradient-to-b from-glow-a to-glow-b text-black' : 'bg-[#111115]/95 text-white'
      }`}
    >
      {children}
    </motion.button>
  );
}
