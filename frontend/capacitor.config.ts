import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.aniverse.app",
  appName: "AniVerse",
  webDir: "dist",
  backgroundColor: "#0a0a0d",
  server: {
    url: "https://anime-verse-ytter.pages.dev",
    cleartext: false,
    androidScheme: "https",
    allowNavigation: [
      "anime-verse-ytter.pages.dev",
      "*.pages.dev",
      "animeverse-z6p4.onrender.com",
      "aniverse-stream.andreidilag12.workers.dev",
    ],
  },
  android: {
    allowMixedContent: true,
    backgroundColor: "#0a0a0d",
  },
};

export default config;
