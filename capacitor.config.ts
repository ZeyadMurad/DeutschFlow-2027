// Capacitor configuration for DeutschFlow Live Community native mobile shells.
// The existing React/Vite app (dist/) and Render backend (https://deutschflow-304k.onrender.com)
// stay completely intact; native Android (MediaProjection) and iOS (ReplayKit) shells
// add OS-level full-device screen broadcasting while keeping the exact same room & audio engine.

const config = {
  appId: 'com.deutschflow.live',
  appName: 'DeutschFlow',
  webDir: 'dist',
  server: {
    // Load the live production site so web updates roll out instantly without republishing the APK,
    // while keeping the native Capacitor bridge & MediaProjection/ReplayKit plugins active.
    url: 'https://deutschflow-304k.onrender.com',
    cleartext: false,
    allowNavigation: ['deutschflow-304k.onrender.com', '*.onrender.com'],
  },
  android: {
    allowMixedContent: false,
    captureInput: false,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'automatic',
    allowsLinkPreview: false,
  },
};

export default config;
