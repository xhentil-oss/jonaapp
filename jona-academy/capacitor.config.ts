import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.jonaacademy.app',
  appName: 'Jona Academy',
  webDir: 'dist',
  plugins: {
    SocialLogin: {
      // Vetëm Google dhe Apple; Facebook/Twitter nuk përfshihen në app.
      providers: { google: true, apple: true, facebook: false, twitter: false },
      logLevel: 1,
    },
  },
};

export default config;
