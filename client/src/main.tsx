import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/unbounded/500.css';
import '@fontsource/unbounded/700.css';
import '@fontsource/unbounded/800.css';
import '@fontsource/montserrat/500.css';
import '@fontsource/montserrat/600.css';
import '@fontsource/montserrat/700.css';
import '@fontsource/montserrat/800.css';
import '@fontsource/montserrat/900.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import './index.css';
import App from './App';
import { restoreFavicon } from './lib/appIcon';
import { readCachedMe } from './lib/cachedMe';
import { applyDesign } from './lib/design';
import { useStore } from './lib/store';
import { initToken, loadToken } from './lib/tokenStore';

restoreFavicon();
applyDesign();

// Токен лежит в защищённом хранилище (exe, apk) — достаём его до первого экрана
void initToken().finally(() => {
  // Вернувшийся человек: главный экран (карта) открывается сразу по сохранённому профилю, а не после ответа сервера.
  // Его кусок бандла начинаем грузить тут же, не дожидаясь первого рендера. Недействительный токен проверится параллельно и разлогинит
  if (loadToken()) {
    const cached = readCachedMe();
    if (cached) useStore.setState({ me: cached });
    void import('./components/Home');
  }
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
});
