import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.aniverse.app",
  appName: "AniVerse",
  webDir: "dist",
  backgroundColor: "#0a0a0d",
  server: {
    androidScheme: "https",
  },
  android: {
    allowMixedContent: true,
    backgroundColor: "#0a0a0d",
  },
};

export default config;
