import { useEffect } from "react";
import { X, Download, ShieldCheck } from "lucide-react";

interface ApkDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const STEPS = [
  {
    title: "Confirm the download",
    detail:
      'If your browser warns "File might be harmful", tap Download anyway to save AniVerse.apk.',
  },
  {
    title: "Allow your browser to install apps",
    detail:
      'Tap AniVerse.apk in your Downloads or notification bar. If prompted, tap Settings and turn on "Allow from this source".',
  },
  {
    title: "Install past Play Protect (if shown)",
    detail:
      'If Google Play Protect appears, tap More details → Install anyway. This only shows because the app is downloaded directly instead of from Google Play.',
  },
];

export function ApkDownloadModal({ isOpen, onClose }: ApkDownloadModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="apk-guide-title"
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-xl border border-white/10 bg-[#111116] p-5 sm:p-6 shadow-2xl space-y-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="AniVerse"
              className="w-11 h-11 rounded-xl border border-white/10 shrink-0"
            />
            <div>
              <h2 id="apk-guide-title" className="text-base font-bold text-white leading-tight">
                Install AniVerse on Android
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                Direct APK • ~5.2 MB • Android 7.0+
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close install guide"
            className="p-1.5 rounded-lg text-muted-foreground hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Step Guide */}
        <ol className="space-y-3">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              className="flex items-start gap-3 rounded-lg border border-white/[0.07] bg-white/[0.03] p-3"
            >
              <span className="w-5 h-5 rounded-full bg-primary text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                {index + 1}
              </span>
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-semibold text-white">{step.title}</p>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {step.detail}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <div className="flex items-center gap-2 text-[11px] text-muted-foreground/85 px-1">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Your download should start automatically. Tap below if it didn&apos;t.</span>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2.5 pt-1">
          <a
            href="/downloads/AniVerse.apk"
            download="AniVerse.apk"
            className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-white hover:bg-neutral-200 text-black text-xs font-bold transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>Download AniVerse.apk</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-lg border border-white/10 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default ApkDownloadModal;
