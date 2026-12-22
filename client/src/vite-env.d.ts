/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SERVER_URL?: string;
}

/** Версия из package.json (подставляет Vite) */
declare const __APP_VERSION__: string;
