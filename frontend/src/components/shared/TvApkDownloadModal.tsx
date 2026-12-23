import { useEffect, useState } from "react";
import { Check, Copy, Download, ShieldCheck, Tv, X } from "lucide-react";

interface TvApkDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const TV_APK_URL = "https://anime-verse-ytter.pages.dev/downloads/AniVerse-TV.apk";

const STEPS = [
  {
    title: "Install the free Downloader app on your TV",
    detail:
      'Open Google Play Store (or Amazon Appstore on Fire TV), search for "Downloader by AFTVnews", and install it.',
  },
  {
    title: "Allow Downloader to install apps",
    detail:
      'Go to TV Settings → Apps → Special app access → Install unknown apps (or Developer Options on Fire TV) and enable Downloader.',
  },
  {
    title: "Enter the link and install",
    detail:
      `Open Downloader, type ${TV_APK_URL} and press Go → Install. AniVerse TV updates automatically afterward!`,
  },
];

export function TvApkDownloadModal({ isOpen, onClose }: TvApkDownloadModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(TV_APK_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tv-apk-guide-title"
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-xl border border-white/10 bg-[#111116] p-5 sm:p-6 shadow-2xl space-y-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl border border-primary/40 bg-primary/15 flex items-center justify-center shrink-0">
              <Tv className="w-6 h-6 text-primary" />
            </div>
            <div>
              <h2 id="tv-apk-guide-title" className="text-base font-bold text-white leading-tight">
                Install AniVerse on Google / Android TV
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                Google TV • Android TV • Fire TV • No PC needed
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close TV install guide"
            className="p-1.5 rounded-lg text-muted-foreground hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Copyable URL */}
        <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/40 px-3 py-2">
          <code className="flex-1 text-[11px] text-white/90 truncate select-all">
            {TV_APK_URL}
          </code>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white transition-colors shrink-0 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? "Copied" : "Copy"}</span>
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
                <p className="text-[11px] text-muted-foreground leading-relaxed break-words">
                  {step.detail}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <div className="flex items-center gap-2 text-[11px] text-muted-foreground/85 px-1">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Works with any TV remote (40&quot;–80&quot; 10-foot layout). Updates live automatically.</span>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2.5 pt-1">
          <a
            href="/downloads/AniVerse-TV.apk"
            download="AniVerse-TV.apk"
            className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-white hover:bg-neutral-200 text-black text-xs font-bold transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>Download AniVerse-TV.apk</span>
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
