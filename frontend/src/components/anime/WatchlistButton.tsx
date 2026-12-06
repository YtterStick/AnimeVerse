import { Check, Plus } from "lucide-react";

interface WatchlistButtonProps {
  isSaved: boolean;
  onClick: () => void;
  savedLabel?: string;
  unsavedLabel?: string;
  emphasizeUnsaved?: boolean;
  className?: string;
}

export function WatchlistButton({
  isSaved,
  onClick,
  savedLabel = "In Watchlist",
  unsavedLabel = "Add to List",
  emphasizeUnsaved = false,
  className = "",
}: WatchlistButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isSaved}
      className={`group/wl inline-flex items-center justify-center gap-2 h-11 rounded-lg border text-sm font-semibold select-none cursor-pointer transition-[background-color,border-color,color,transform] duration-200 ease-out active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
        isSaved
          ? "bg-primary/15 border-primary/40 text-white hover:bg-primary/25 hover:border-primary/60"
          : emphasizeUnsaved
            ? "bg-primary border-primary text-white hover:bg-primary/90"
            : "bg-white/[0.08] border-white/15 text-white hover:bg-white/[0.15] hover:border-white/30"
      } ${className}`}
    >
      <span className="relative w-4 h-4 shrink-0" aria-hidden="true">
        <Plus
          className={`absolute inset-0 w-4 h-4 transition-all duration-200 ease-out ${
            isSaved
              ? "opacity-0 scale-50 rotate-90"
              : "opacity-100 scale-100 rotate-0 group-hover/wl:scale-110"
          }`}
        />
        <Check
          className={`absolute inset-0 w-4 h-4 text-primary transition-all duration-200 ease-out ${
            isSaved
              ? "opacity-100 scale-100 rotate-0"
              : "opacity-0 scale-50 -rotate-45"
          }`}
        />
      </span>
      <span>{isSaved ? savedLabel : unsavedLabel}</span>
    </button>
  );
}
