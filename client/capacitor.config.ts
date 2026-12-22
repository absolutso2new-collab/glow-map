import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.glow.mobile',
  appName: 'Glow',
  webDir: 'dist',
  backgroundColor: '#000000',
  android: {
    // Сервер один и по https — смешанный контент (http внутри https) не нужен
    allowMixedContent: false,
    // Отладка WebView по chrome://inspect в выпущенном приложении выключена
    webContentsDebuggingEnabled: false
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#000000',
      overlaysWebView: false
    }
  }
};

export default config;
