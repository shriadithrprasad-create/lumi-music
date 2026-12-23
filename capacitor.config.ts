import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor wraps the built web app (dist/) into native Android and iOS projects.
 * Native projects are generated, not committed:
 *   npx cap add android && npx cap add ios
 *   npx cap sync
 */
const config: CapacitorConfig = {
  appId: 'app.lumi.music',
  appName: 'Lumi Music',
  webDir: 'dist',
  backgroundColor: '#0b0807',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#0b0807',
  },
  ios: {
    backgroundColor: '#0b0807',
    contentInset: 'always',
  },
};

export default config;
