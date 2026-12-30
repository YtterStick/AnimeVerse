import { useCallback, useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Download, RefreshCw, Sparkles, X } from "lucide-react";

interface PlatformReleaseInfo {
  latestVersion: string;
  latestBuild?: number;
  minVersion?: string;
  forceUpdate?: boolean;
  downloadUrl: string;
  notes?: string[];
}

interface AppVersionManifest {
  android?: PlatformReleaseInfo;
  androidTv?: PlatformReleaseInfo;
  ios?: PlatformReleaseInfo;
  webBuild?: string;
}

interface NativeUpdatePromptState {
  platform: "android" | "ios";
  installedVersion: string;
  latestVersion: string;
  downloadUrl: string;
  notes: string[];
  mandatory: boolean;
}

const VERSION_MANIFEST_URL = "https://anime-verse-ytter.pages.dev/app-version.json";
const GITHUB_LATEST_RELEASE_API =
  "https://api.github.com/repos/YtterStick/AnimeVerse/releases/latest";
const DISMISSED_STORAGE_KEY = "aniverse:dismissed-app-update";
const CHECK_THROTTLE_MS = 5 * 60 * 1000;
const DISMISS_TTL_MS = 24 * 60 * 60 * 1000;

function compareVersions(a: string, b: string): number {
  const clean = (v: string) =>
    v
      .trim()
      .replace(/^v/i, "")
      .split(".")
      .map((part) => {
        const num = parseInt(part.replace(/[^0-9].*$/, ""), 10);
        return Number.isFinite(num) ? num : 0;
      });
  const pa = clean(a);
  const pb = clean(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = pa[i] ?? 0;
    const nb = pb[i] ?? 0;
    if (na !== nb) return na > nb ? 1 : -1;
  }
  return 0;
}

function readDismissedVersion(version: string): boolean {
  try {
    const raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { version?: string; at?: number };
    if (parsed.version !== version) return false;
    return typeof parsed.at === "number" && Date.now() - parsed.at < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

function writeDismissedVersion(version: string): void {
  try {
    localStorage.setItem(
      DISMISSED_STORAGE_KEY,
      JSON.stringify({ version, at: Date.now() })
    );
  } catch {
    // Ignore storage errors
  }
}

async function resolveDirectAssetUrl(
  fallbackUrl: string,
  platform: "android" | "ios"
): Promise<string> {
  const ext = platform === "android" ? ".apk" : ".ipa";
  if (fallbackUrl.toLowerCase().includes(ext)) return fallbackUrl;
  if (!/github\.com\/[^/]+\/[^/]+\/releases\/latest/i.test(fallbackUrl)) {
    return fallbackUrl;
  }

  try {
    const res = await fetch(GITHUB_LATEST_RELEASE_API, {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return fallbackUrl;
    const data = (await res.json()) as {
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const match = (data.assets || []).find(
      (a) =>
        typeof a.name === "string" &&
        a.name.toLowerCase().endsWith(ext) &&
        typeof a.browser_download_url === "string"
    );
    return match?.browser_download_url || data.html_url || fallbackUrl;
  } catch {
    return fallbackUrl;
  }
}

export function AppUpdatePrompt() {
  const [nativeUpdate, setNativeUpdate] = useState<NativeUpdatePromptState | null>(null);
  const [isOpeningDownload, setIsOpeningDownload] = useState(false);
  const [webUpdateReady, setWebUpdateReady] = useState(false);
  const [upToDateToast, setUpToDateToast] = useState<string | null>(null);

  const initialWebBuildRef = useRef<string | null>(null);
  const lastCheckAtRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);

  const showUpToDateToast = useCallback((text: string) => {
    setUpToDateToast(text);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setUpToDateToast(null), 3500);
  }, []);

  const checkForUpdates = useCallback(
    async (manual = false) => {
      const now = Date.now();
      if (!manual && now - lastCheckAtRef.current < CHECK_THROTTLE_MS) return;
      lastCheckAtRef.current = now;

      let manifest: AppVersionManifest | null = null;
      try {
        const res = await fetch(`${VERSION_MANIFEST_URL}?t=${now}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(6000),
        });
        if (!res.ok) return;
        manifest = (await res.json()) as AppVersionManifest;
      } catch {
        return;
      }
      if (!manifest) return;

      // 1. Live web build check (works on Capacitor live-URL apps & browser/PWA)
      if (manifest.webBuild) {
        if (!initialWebBuildRef.current) {
          initialWebBuildRef.current = manifest.webBuild;
        } else if (manifest.webBuild !== initialWebBuildRef.current) {
          setWebUpdateReady(true);
        }
      }

      // 2. Native Android / iOS APK/IPA version check
      if (!Capacitor.isNativePlatform()) {
        if (manual && manifest.webBuild === initialWebBuildRef.current) {
          showUpToDateToast("You're on the latest version");
        }
        return;
      }

      const rawPlatform = Capacitor.getPlatform();
      if (rawPlatform !== "android" && rawPlatform !== "ios") return;
      const isAndroidTv =
        rawPlatform === "android" &&
        Boolean(
          (window as Window & { AniVerseNative?: { isAndroidTv?: () => boolean } })
            .AniVerseNative?.isAndroidTv?.()
        );
      const cfg = isAndroidTv ? manifest.androidTv || manifest.android : manifest[rawPlatform];
      if (!cfg?.latestVersion || !cfg.downloadUrl) return;

      try {
        const info = await CapApp.getInfo();
        const installedVersion = info.version || "1.0";
        const installedBuild = parseInt(info.build, 10) || 0;
        const latestBuild = cfg.latestBuild || 0;

        const hasUpdate =
          compareVersions(cfg.latestVersion, installedVersion) > 0 ||
          (latestBuild > 0 && installedBuild > 0 && latestBuild > installedBuild);

        if (!hasUpdate) {
          setNativeUpdate(null);
          if (manual) {
            showUpToDateToast(`You're up to date (v${installedVersion})`);
          }
          return;
        }

        const mandatory =
          Boolean(cfg.forceUpdate) ||
          (Boolean(cfg.minVersion) && compareVersions(cfg.minVersion!, installedVersion) > 0);

        if (!mandatory && !manual && readDismissedVersion(cfg.latestVersion)) {
          return;
        }

        setNativeUpdate({
          platform: rawPlatform,
          installedVersion,
          latestVersion: cfg.latestVersion,
          downloadUrl: cfg.downloadUrl,
          notes: Array.isArray(cfg.notes) ? cfg.notes : [],
          mandatory,
        });
      } catch {
        // Ignore if native App plugin unavailable
      }
    },
    [showUpToDateToast]
  );

  useEffect(() => {
    void checkForUpdates(true);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void checkForUpdates(false);
      }
    };
    const onManualCheck = () => {
      void checkForUpdates(true);
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("aniverse:check-updates", onManualCheck);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapApp.addListener("appStateChange", ({ isActive }) => {
        if (isActive) {
          void checkForUpdates(false);
        }
      })
        .then((handle) => {
          appStateHandle = handle;
        })
        .catch(() => {});
    }

    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("aniverse:check-updates", onManualCheck);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (appStateHandle) {
        void appStateHandle.remove().catch(() => {});
      }
    };
  }, [checkForUpdates]);

  const handleOpenUpdate = async () => {
    if (!nativeUpdate || isOpeningDownload) return;
    setIsOpeningDownload(true);
    try {
      const targetUrl = await resolveDirectAssetUrl(
        nativeUpdate.downloadUrl,
        nativeUpdate.platform
      );
      if (Capacitor.isNativePlatform()) {
        await Browser.open({ url: targetUrl });
      } else {
        window.open(targetUrl, "_blank", "noopener,noreferrer");
      }
    } catch {
      window.open(nativeUpdate.downloadUrl, "_blank", "noopener,noreferrer");
    } finally {
      setIsOpeningDownload(false);
    }
  };

  const handleDismissNative = () => {
    if (!nativeUpdate || nativeUpdate.mandatory) return;
    writeDismissedVersion(nativeUpdate.latestVersion);
    setNativeUpdate(null);
  };

  return (
    <>
      {/* Native Android / iOS App Update Modal */}
      {nativeUpdate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="aniverse-update-title"
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#121216] p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/20 border border-primary/35 text-primary">
                  <Sparkles className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="aniverse-update-title"
                    className="text-base font-bold text-white leading-tight"
                  >
                    New Update Available
                  </h2>
                  <p className="text-xs text-white/60 tabular-nums mt-0.5">
                    v{nativeUpdate.installedVersion} →{" "}
                    <span className="font-semibold text-primary">
                      v{nativeUpdate.latestVersion}
                    </span>
                  </p>
                </div>
              </div>
              {!nativeUpdate.mandatory && (
                <button
                  type="button"
                  onClick={handleDismissNative}
                  aria-label="Dismiss update notification"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {nativeUpdate.notes.length > 0 && (
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-white/50">
                  What&apos;s New
                </p>
                <ul className="space-y-1.5 text-xs text-white/85 leading-relaxed list-disc list-inside">
                  {nativeUpdate.notes.map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              {!nativeUpdate.mandatory && (
                <button
                  type="button"
                  onClick={handleDismissNative}
                  className="rounded-lg border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-semibold text-white/85 hover:bg-white/[0.12] transition-colors cursor-pointer"
                >
                  Later
                </button>
              )}
              <button
                type="button"
                onClick={handleOpenUpdate}
                disabled={isOpeningDownload}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white shadow-lg hover:bg-primary/90 disabled:opacity-70 transition-colors cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>{isOpeningDownload ? "Opening..." : "Update Now"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Web Update Ready Toast */}
      {webUpdateReady && !nativeUpdate && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9990] flex items-center gap-3 rounded-xl border border-white/15 bg-[#121216]/95 px-4 py-2.5 text-xs text-white shadow-2xl backdrop-blur-md">
          <RefreshCw className="h-4 w-4 text-primary shrink-0" />
          <span className="font-medium whitespace-nowrap">New AniVerse update ready</span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md bg-primary px-2.5 py-1 text-[11px] font-bold text-white hover:bg-primary/90 transition-colors cursor-pointer shrink-0"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setWebUpdateReady(false)}
            aria-label="Dismiss update toast"
            className="text-white/55 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Brief Manual Check Feedback Toast */}
      {upToDateToast && !nativeUpdate && !webUpdateReady && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[9990] rounded-xl border border-white/15 bg-[#121216]/95 px-4 py-2 text-xs font-medium text-white shadow-2xl backdrop-blur-md">
          {upToDateToast}
        </div>
      )}
    </>
  );
}

export default AppUpdatePrompt;
