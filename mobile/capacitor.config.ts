import type { CapacitorConfig } from '@capacitor/cli';

/** Loads the live /app so web releases ship without a store update. www/ holds only the offline page.
 *  One config for Android (mobile/android) and iOS (mobile/ios, docs/ios-setup.md). */
const config: CapacitorConfig = {
  appId: 'io.sisma.app',
  appName: 'sisma',
  webDir: 'www',
  server: {
    url: 'https://sisma.io/app',
    allowNavigation: ['sisma.io', 'www.sisma.io'],
    errorPath: 'offline.html',
  },
  android: { allowMixedContent: false, backgroundColor: '#6C4BF4' },
  // iOS: the page draws under the status bar and home indicator itself (viewport-fit=cover, safe-area insets).
  ios: { backgroundColor: '#6C4BF4', contentInset: 'never' },
  plugins: {
    // Hidden by the web splash (app/src/components/splash/Splash.tsx) once it is painted; 10 s is only the fallback.
    SplashScreen: { launchShowDuration: 10000, launchAutoHide: true, launchFadeOutDuration: 0, backgroundColor: '#6C4BF4', showSpinner: false },
    SystemBars: { insetsHandling: 'native', initialViewportFitValueHint: 'cover' },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
    // Native sign-in: Google (Android Credential Manager; iOS Google SDK) and Sign in with Apple (iOS). The other
    // providers are not bundled.
    SocialLogin: { providers: { google: true, facebook: false, apple: true, twitter: false }, logLevel: 1 },
  },
};

export default config;
