import { useEffect, useState } from "react";
import { X, Download, ExternalLink, Info, Smartphone, ShieldCheck } from "lucide-react";

interface IpaDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type InstallMethod = "sidestore" | "trollstore" | "pwa";

interface StepItem {
  title: string;
  detail: string;
  link?: { label: string; href: string };
}

const METHODS: Record<
  InstallMethod,
  {
    label: string;
    badge: string;
    summary: string;
    steps: StepItem[];
    showsIpaDownload: boolean;
  }
> = {
  sidestore: {
    label: "SideStore",
    badge: "iOS 17+",
    summary:
      "Full native app with fullscreen landscape lock. Free — needs a PC once to set up SideStore, then refreshes on your iPhone over Wi-Fi.",
    showsIpaDownload: true,
    steps: [
      {
        title: "Install SideStore on your iPhone",
        detail:
          "If you don't have SideStore (or AltStore / Sideloadly) yet, follow their quick free setup guide first.",
        link: { label: "Get SideStore (sidestore.io)", href: "https://sidestore.io/" },
      },
      {
        title: "Download AniVerse.ipa",
        detail:
          'Tap "Download AniVerse.ipa" below in Safari to save it to your iPhone Files app (Downloads folder).',
      },
      {
        title: "Install & refresh every 7 days",
        detail:
          "Open SideStore → tap the + icon → select AniVerse.ipa. Once a week, tap Refresh All inside SideStore on Wi-Fi (takes ~10s, no PC needed).",
      },
    ],
  },
  trollstore: {
    label: "TrollStore",
    badge: "Permanent",
    summary:
      "Truly permanent native install (never expires, no 7-day refresh, no PC). Only works on iOS 14.0 – 16.6.1 and iOS 17.0.",
    showsIpaDownload: true,
    steps: [
      {
        title: "Check your iOS version & install TrollStore",
        detail:
          "Go to Settings → General → About → iOS Version. If it is 16.6.1 or lower (or 17.0), install TrollStore first.",
        link: {
          label: "TrollStore Install Guide",
          href: "https://ios.cfw.guide/installing-trollstore/",
        },
      },
      {
        title: "Download AniVerse.ipa",
        detail: 'Tap "Download AniVerse.ipa" below in Safari to save the file to your iPhone.',
      },
      {
        title: "Open in TrollStore",
        detail:
          "Tap AniVerse.ipa in Safari Downloads (or Files) → tap Share → Open in TrollStore → Install. It will stay installed permanently.",
      },
    ],
  },
  pwa: {
    label: "No PC (Safari)",
    badge: "Instant",
    summary:
      "Fastest phone-only option — 3 taps in Safari, never expires. Note: Safari web apps can't force landscape lock, so turn off iPhone Rotation Lock to watch horizontally.",
    showsIpaDownload: false,
    steps: [
      {
        title: "Open AniVerse in Safari",
        detail: "Make sure you're viewing this site in Apple Safari (not Chrome or an in-app browser).",
      },
      {
        title: "Tap the Share button",
        detail: "Tap the Share icon (square with an upward arrow) at the bottom toolbar of Safari.",
      },
      {
        title: "Tap Add to Home Screen",
        detail: 'Scroll down, tap "Add to Home Screen", then tap "Add" in the top-right corner.',
      },
    ],
  },
};

export function IpaDownloadModal({ isOpen, onClose }: IpaDownloadModalProps) {
  const [method, setMethod] = useState<InstallMethod>("sidestore");

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const active = METHODS[method];

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ipa-guide-title"
    >
      <div
        className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-xl border border-white/10 bg-[#111116] p-5 sm:p-6 shadow-2xl space-y-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6"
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
              <h2 id="ipa-guide-title" className="text-base font-bold text-white leading-tight">
                Install AniVerse on iOS
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                Native IPA (Sideload) or Safari Web App • iOS 15+
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close iOS install guide"
            className="p-1.5 rounded-lg text-muted-foreground hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Method Tabs */}
        <div
          role="tablist"
          aria-label="iOS installation method"
          className="grid grid-cols-3 gap-1.5 rounded-lg bg-white/[0.04] p-1 border border-white/[0.07]"
        >
          {(Object.keys(METHODS) as InstallMethod[]).map((key) => {
            const item = METHODS[key];
            const selected = method === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setMethod(key)}
                className={`rounded-md px-2 py-2 text-center transition-colors cursor-pointer ${
                  selected
                    ? "bg-primary text-white shadow-sm"
                    : "text-muted-foreground hover:text-white hover:bg-white/[0.05]"
                }`}
              >
                <div className="text-xs font-semibold leading-tight">{item.label}</div>
                <div
                  className={`text-[10px] mt-0.5 leading-tight ${
                    selected ? "text-white/85" : "text-muted-foreground/75"
                  }`}
                >
                  {item.badge}
                </div>
              </button>
            );
          })}
        </div>

        {/* Method Summary */}
        <div className="flex items-start gap-2 rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 text-[11px] text-muted-foreground leading-relaxed">
          <Info className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
          <span>{active.summary}</span>
        </div>

        {/* 3-Step Guide */}
        <ol className="space-y-2.5">
          {active.steps.map((step, index) => (
            <li
              key={step.title}
              className="flex items-start gap-3 rounded-lg border border-white/[0.07] bg-white/[0.03] p-3"
            >
              <span className="w-5 h-5 rounded-full bg-primary text-white text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                {index + 1}
              </span>
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-semibold text-white">{step.title}</p>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {step.detail}
                </p>
                {step.link && (
                  <a
                    href={step.link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline pt-0.5"
                  >
                    <span>{step.link.label}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </li>
          ))}
        </ol>

        <div className="flex items-center gap-2 text-[11px] text-muted-foreground/85 px-1">
          {active.showsIpaDownload ? (
            <>
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Unsigned IPA — works with SideStore, AltStore, Sideloadly, TrollStore &amp; UDID signers.</span>
            </>
          ) : (
            <>
              <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Runs full-screen from your Home Screen and updates automatically.</span>
            </>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2.5 pt-1">
          {active.showsIpaDownload && (
            <a
              href="/downloads/AniVerse.ipa"
              download="AniVerse.ipa"
              className="flex-1 inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-white hover:bg-neutral-200 text-black text-xs font-bold transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>Download AniVerse.ipa</span>
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className={`${
              active.showsIpaDownload ? "px-4" : "flex-1 px-4"
            } h-10 rounded-lg border border-white/10 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-white transition-colors cursor-pointer`}
          >
            {active.showsIpaDownload ? "Close" : "Got it"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default IpaDownloadModal;
