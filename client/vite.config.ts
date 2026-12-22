import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const { version } = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));

// base: './' — чтобы сборка открывалась и из Electron (file://), и из Android WebView
// Заранее открываем соединения (DNS + TLS) к серверу Glow и к картографическому серверу: приложение уже на первом кадре знает,
// куда пойдут первые запросы, и не тратит на рукопожатие время после загрузки скриптов
const server = (process.env.VITE_SERVER_URL || 'http://localhost:3000').replace(/\/+$/, '');
const preconnect = (href: string) => ({ tag: 'link', attrs: { rel: 'preconnect', href, crossorigin: '' }, injectTo: 'head-prepend' as const });

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'glow-preconnect',
      transformIndexHtml: () => [preconnect(server), preconnect('https://tiles.basemaps.cartocdn.com'), preconnect('https://basemaps.cartocdn.com')]
    }
  ],
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: {
    alias: { '@': resolve(__dirname, './src') }
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', changeOrigin: true },
      '/media': { target: 'http://127.0.0.1:3000', changeOrigin: true },
      '/ws': { target: 'ws://127.0.0.1:3000', ws: true }
    }
  },
  build: {
    chunkSizeWarningLimit: 1000,
    // Продакшен без карт исходников (.map) и с минификацией: по бандлу нельзя вернуться к читаемому коду
    sourcemap: false,
    minify: 'esbuild',
    rollupOptions: {
      output: {
        // Тяжёлые библиотеки — отдельными кусками: карта грузится только вместе с главным экраном
        // (экран входа её не тянет), а при обновлении приложения кэш неизменных библиотек сохраняется
        manualChunks(id) {
          // CSS карты остаётся в общем стиле (порядок перед index.css важен), иначе входной кусок потянет за собой весь maplibre
          if (!id.includes('node_modules') || id.endsWith('.css')) return undefined;
          if (id.includes('maplibre-gl')) return 'maplibre';
          if (id.includes('framer-motion') || id.includes('motion-dom') || id.includes('motion-utils')) return 'motion';
          if (/node_modules[\/](react|react-dom|scheduler)[\/]/.test(id)) return 'react';
          return undefined;
        }
      }
    }
  }
});
