import type { MangaItem } from "@/lib/mangaApi";

type FormatItem = Pick<MangaItem, "format" | "countryOfOrigin">;

export interface MangaFormatStyle {
  label: string;
  overlayClass: string;
  inlineClass: string;
  isNovel: boolean;
}

export function getMangaFormatStyle(item: FormatItem): MangaFormatStyle {
  if (item.format === "NOVEL") {
    return {
      label: "Novel",
      isNovel: true,
      overlayClass: "bg-amber-500/95 text-black border-amber-300/70 shadow-sm",
      inlineClass: "bg-amber-500/20 text-amber-300 border-amber-400/40",
    };
  }
  if (item.format === "ONE_SHOT") {
    return {
      label: "One-Shot",
      isNovel: false,
      overlayClass: "bg-violet-600/90 text-white border-violet-300/40 shadow-sm",
      inlineClass: "bg-violet-500/20 text-violet-300 border-violet-400/35",
    };
  }
  if (item.countryOfOrigin === "KR") {
    return {
      label: "Manhwa",
      isNovel: false,
      overlayClass: "bg-sky-500/90 text-white border-sky-300/45 shadow-sm",
      inlineClass: "bg-sky-500/20 text-sky-300 border-sky-400/35",
    };
  }
  if (item.countryOfOrigin === "CN" || item.countryOfOrigin === "TW") {
    return {
      label: "Manhua",
      isNovel: false,
      overlayClass: "bg-emerald-600/90 text-white border-emerald-300/45 shadow-sm",
      inlineClass: "bg-emerald-500/20 text-emerald-300 border-emerald-400/35",
    };
  }
  return {
    label: "Manga",
    isNovel: false,
    overlayClass: "bg-primary/90 text-white border-white/20 shadow-sm",
    inlineClass: "bg-primary/20 text-rose-300 border-primary/40",
  };
}

interface MangaFormatBadgeProps {
  item: FormatItem;
  variant?: "overlay" | "inline";
  size?: "xs" | "sm";
  className?: string;
}

export function MangaFormatBadge({
  item,
  variant = "overlay",
  size = "xs",
  className = "",
}: MangaFormatBadgeProps) {
  const style = getMangaFormatStyle(item);
  const sizeClass =
    size === "sm" ? "text-[11px] px-2 py-0.5" : "text-[10px] px-1.5 py-0.5";
  const variantClass =
    variant === "overlay"
      ? `${style.overlayClass} backdrop-blur-sm`
      : style.inlineClass;

  return (
    <span
      className={`inline-flex items-center rounded border font-bold tracking-wider uppercase leading-none shrink-0 ${sizeClass} ${variantClass} ${className}`.trim()}
    >
      {style.label}
    </span>
  );
}
