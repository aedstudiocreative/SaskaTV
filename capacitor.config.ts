import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aedstudiocreative.saskatv',
  appName: 'SaskaTV',
  webDir: 'dist',
  backgroundColor: '#090B0F',
  android: {
    allowMixedContent: true,
    backgroundColor: '#090B0F',
    captureInput: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1800,
      launchAutoHide: true,
      launchFadeOutDuration: 300,
      backgroundColor: '#090B0F',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#090B0F',
      overlaysWebView: false,
    },
  },
};

export default config;
