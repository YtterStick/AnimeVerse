import { useEffect, useState } from "react";
import { Check, CheckCircle2, Copy, Download, Monitor, ShieldCheck, Smartphone, Tv } from "lucide-react";
import { ApkDownloadModal } from "@/components/shared/ApkDownloadModal";
import { TvApkDownloadModal } from "@/components/shared/TvApkDownloadModal";
import { IpaDownloadModal } from "@/components/shared/IpaDownloadModal";
import { InstallAppModal, usePwaInstall } from "@/components/shared/InstallAppModal";

const TV_APK_URL = "https://anime-verse-ytter.pages.dev/downloads/AniVerse-TV.apk";

export function DownloadsPage() {
  const { canPromptNative, isInstalled, triggerNativeInstall } = usePwaInstall();
  const [apkModalOpen, setApkModalOpen] = useState(false);
  const [tvModalOpen, setTvModalOpen] = useState(false);
  const [ipaModalOpen, setIpaModalOpen] = useState(false);
  const [pcModalOpen, setPcModalOpen] = useState(false);
  const [copiedTvUrl, setCopiedTvUrl] = useState(false);
  const [versions, setVersions] = useState<{
    android: string;
    androidTv: string;
    ios: string;
  }>({
    android: "1.25",
    androidTv: "1.25",
    ios: "1.23",
  });

  useEffect(() => {
    document.title = "Downloads • AniVerse";
    fetch(`/app-version.json?t=${Date.now()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        setVersions({
          android: data.android?.latestVersion || "1.25",
          androidTv: data.androidTv?.latestVersion || "1.25",
          ios: data.ios?.latestVersion || "1.23",
        });
      })
      .catch(() => {});
  }, []);

  const handleCopyTvUrl = async () => {
    try {
      await navigator.clipboard.writeText(TV_APK_URL);
      setCopiedTvUrl(true);
      window.setTimeout(() => setCopiedTvUrl(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleInstallPcPwa = async () => {
    if (canPromptNative) {
      const outcome = await triggerNativeInstall();
      if (outcome === "accepted") return;
    }
    setPcModalOpen(true);
  };

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-10">
      {/* Header */}
      <div className="space-y-3 text-center max-w-2xl mx-auto">
        <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/15 border border-primary/30 text-primary text-xs font-bold uppercase tracking-wider">
          <Download className="w-3.5 h-3.5" />
          Official AniVerse Apps
        </span>
        <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
          Download AniVerse
        </h1>
        <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
          Install AniVerse on your Windows/Mac PC, Android phone, Google TV / Android TV / Fire TV,
          or iPhone/iPad. All apps receive live UI and server updates automatically.
        </p>
      </div>

      {/* Download Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {/* PC / Mac Desktop App (PWA) */}
        <div className="rounded-2xl border border-white/15 bg-[#121218] p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="w-12 h-12 rounded-xl bg-white/[0.08] border border-white/15 flex items-center justify-center text-white">
                <Monitor className="w-6 h-6" />
              </div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-400">
                Desktop PWA
              </span>
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">PC &amp; Mac App</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Windows • macOS • Linux • ChromeOS
              </p>
            </div>
            <ul className="space-y-2 text-xs text-white/80 list-disc list-inside">
              <li>Standalone app window with taskbar/dock icon</li>
              <li>Instant 1-click install on Chrome, Edge, &amp; Brave</li>
              <li>Always up-to-date with zero manual downloads</li>
            </ul>
          </div>

          <div className="space-y-2">
            {isInstalled ? (
              <div className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-sm font-bold">
                <CheckCircle2 className="w-4 h-4" />
                <span>Installed on This Device</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleInstallPcPwa}
                className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-white hover:bg-neutral-200 text-black text-sm font-bold transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{canPromptNative ? "Install PC App Now" : "Install PC / Mac App"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setPcModalOpen(true)}
              className="w-full h-9 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-semibold text-white/80 transition-colors cursor-pointer"
            >
              PC / Mac Install Guide
            </button>
          </div>
        </div>
        {/* Android Phone / Tablet */}
        <div className="rounded-2xl border border-white/10 bg-[#121218] p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="w-12 h-12 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center text-primary">
                <Smartphone className="w-6 h-6" />
              </div>
              <span className="px-2.5 py-1 rounded-full bg-white/[0.08] text-xs font-bold text-white tabular-nums">
                v{versions.android}
              </span>
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Android App</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Phones &amp; Tablets • Android 7.0+ • ~5.4 MB
              </p>
            </div>
            <ul className="space-y-2 text-xs text-white/80 list-disc list-inside">
              <li>Fullscreen landscape playback &amp; Picture-in-Picture</li>
              <li>Brightness/volume gestures, pinch-to-fill, &amp; screen lock</li>
              <li>Automatic live updates — no reinstall needed for web fixes</li>
            </ul>
          </div>

          <div className="space-y-2">
            <a
              href="/downloads/AniVerse.apk"
              download="AniVerse.apk"
              onClick={() => setApkModalOpen(true)}
              className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-primary hover:bg-primary/90 text-white text-sm font-bold transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Download AniVerse.apk</span>
            </a>
            <button
              type="button"
              onClick={() => setApkModalOpen(true)}
              className="w-full h-9 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-semibold text-white/80 transition-colors cursor-pointer"
            >
              View Install Guide
            </button>
          </div>
        </div>

        {/* Google TV / Android TV / Fire TV */}
        <div className="rounded-2xl border border-primary/40 bg-[#141219] p-6 flex flex-col justify-between gap-6 shadow-[0_0_40px_rgba(235,52,68,0.08)]">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="w-12 h-12 rounded-xl bg-primary/20 border border-primary/40 flex items-center justify-center text-primary">
                <Tv className="w-6 h-6" />
              </div>
              <span className="px-2.5 py-1 rounded-full bg-primary/20 text-xs font-bold text-primary tabular-nums">
                v{versions.androidTv}
              </span>
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Google TV / Android TV</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Google TV • Android TV • Fire TV • ~5.4 MB
              </p>
            </div>
            <ul className="space-y-2 text-xs text-white/80 list-disc list-inside">
              <li>10-foot cinema UI built for 40&quot;–80&quot; TVs</li>
              <li>Full TV remote D-pad &amp; media button support</li>
              <li>Install directly on TV via Downloader — no PC required</li>
            </ul>

            <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1.5">
              <code className="flex-1 text-[10px] text-white/85 truncate select-all">
                {TV_APK_URL}
              </code>
              <button
                type="button"
                onClick={handleCopyTvUrl}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-white shrink-0 cursor-pointer"
              >
                {copiedTvUrl ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedTvUrl ? "Copied" : "Copy"}</span>
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <a
              href="/downloads/AniVerse-TV.apk"
              download="AniVerse-TV.apk"
              onClick={() => setTvModalOpen(true)}
              className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl bg-white hover:bg-neutral-200 text-black text-sm font-bold transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Download AniVerse-TV.apk</span>
            </a>
            <button
              type="button"
              onClick={() => setTvModalOpen(true)}
              className="w-full h-9 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] text-xs font-semibold text-white/80 transition-colors cursor-pointer"
            >
              TV Downloader Steps
            </button>
          </div>
        </div>

        {/* iOS */}
        <div className="rounded-2xl border border-white/10 bg-[#121218] p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="w-12 h-12 rounded-xl bg-white/[0.08] border border-white/15 flex items-center justify-center text-white">
                <Smartphone className="w-6 h-6" />
              </div>
              <span className="px-2.5 py-1 rounded-full bg-white/[0.08] text-xs font-bold text-white tabular-nums">
                v{versions.ios}
              </span>
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">iPhone &amp; iPad (iOS)</h2>
              <p className="text-xs text-muted-foreground mt-1">
                Safari Home Screen App (PWA) &amp; IPA Guide
              </p>
            </div>
            <ul className="space-y-2 text-xs text-white/80 list-disc list-inside">
              <li>Add to Home Screen in 10 seconds with no PC</li>
              <li>Landscape fullscreen video &amp; custom subtitles</li>
              <li>Synced watchlist and watch history across devices</li>
            </ul>
          </div>

          <button
            type="button"
            onClick={() => setIpaModalOpen(true)}
            className="w-full inline-flex items-center justify-center gap-2 h-11 px-4 rounded-xl border border-white/15 bg-white/[0.08] hover:bg-white/[0.14] text-white text-sm font-bold transition-colors cursor-pointer"
          >
            <Smartphone className="w-4 h-4 text-primary" />
            <span>Open iOS Install Guide</span>
          </button>
        </div>
      </div>

      <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
        <span>All APKs are signed release builds hosted directly on AniVerse.</span>
      </div>

      <ApkDownloadModal isOpen={apkModalOpen} onClose={() => setApkModalOpen(false)} />
      <TvApkDownloadModal isOpen={tvModalOpen} onClose={() => setTvModalOpen(false)} />
      <IpaDownloadModal isOpen={ipaModalOpen} onClose={() => setIpaModalOpen(false)} />
      <InstallAppModal
        isOpen={pcModalOpen}
        onClose={() => setPcModalOpen(false)}
        defaultPlatform="desktop"
      />
    </div>
  );
}

export default DownloadsPage;
