import { useId } from "react";

interface LogoMarkProps {
  size?: number;
  className?: string;
}

/**
 * AniVerse brand mark:
 * a geometric "A" whose crossbar is a play button, wrapped by a tilted orbit
 * ring (the "verse") with an anime-style sparkle.
 */
export function LogoMark({ size = 36, className = "" }: LogoMarkProps) {
  const uid = useId().replace(/:/g, "");
  const grad = `av-grad-${uid}`;
  const orbit = `av-orbit-${uid}`;
  const glow = `av-glow-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="AniVerse logo"
    >
      <defs>
        <linearGradient id={grad} x1="8" y1="42" x2="40" y2="6" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#dc2626" />
          <stop offset="0.55" stopColor="#eb3444" />
          <stop offset="1" stopColor="#fb7185" />
        </linearGradient>
        <linearGradient id={orbit} x1="2" y1="30" x2="46" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fb7185" stopOpacity="0.15" />
          <stop offset="0.5" stopColor="#fde68a" />
          <stop offset="1" stopColor="#eb3444" stopOpacity="0.2" />
        </linearGradient>
        <filter id={glow} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="1.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Back half of the orbit (behind the A) */}
      <path
        d="M3.5 36.5C2 31.5 12 24.5 25 22C35 20 43.5 21 45 23"
        stroke={`url(#${orbit})`}
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.55"
      />

      {/* The "A" */}
      <path
        d="M24 5L41.5 42H33.2L24 21.5L14.8 42H6.5L24 5Z"
        fill={`url(#${grad})`}
        filter={`url(#${glow})`}
      />

      {/* Play-button crossbar */}
      <path d="M21.2 27.4L28.8 31.6L21.2 35.8V27.4Z" fill="#ffffff" />

      {/* Front half of the orbit (over the A) */}
      <path
        d="M45 23C46.5 28 37 35 24 38.8C13 41.5 4.8 40 3.5 36.5"
        stroke={`url(#${orbit})`}
        strokeWidth="2.2"
        strokeLinecap="round"
      />

      {/* Sparkle */}
      <path
        d="M39.5 2.5C39.9 6.2 41 7.3 44.5 7.7C41 8.1 39.9 9.2 39.5 12.9C39.1 9.2 38 8.1 34.5 7.7C38 7.3 39.1 6.2 39.5 2.5Z"
        fill="#fff7ed"
      />
      <circle cx="44.5" cy="14" r="1.1" fill="#fda4af" />
    </svg>
  );
}

// AniVerse in katakana: written as Unicode escapes (\u30A2\u30CB\u30D0\u30FC\u30B9)
// so the source file stays pure ASCII and can never be corrupted by editor/tool encodings.
const KATAKANA_TAGLINE = "\u30A2\u30CB\u30D0\u30FC\u30B9";

const JP_FONT_STACK =
  '"Noto Sans JP", "Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic UI", "Yu Gothic", Meiryo, "MS Gothic", sans-serif';

interface LogoProps {
  size?: number;
  showTagline?: boolean;
  hideWordmarkOnXs?: boolean;
  className?: string;
}

/** Full lockup: mark + wordmark (+ katakana tagline). */
export function Logo({
  size = 36,
  showTagline = true,
  hideWordmarkOnXs = false,
  className = "",
}: LogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none shrink-0 ${className}`}>
      <LogoMark
        size={size}
        className="shrink-0 drop-shadow-[0_0_8px_rgba(235,52,68,0.3)] transition-transform duration-300 group-hover:scale-105"
      />
      <span
        className={`${
          hideWordmarkOnXs ? "hidden min-[400px]:flex" : "flex"
        } flex-col leading-none`}
      >
        <span className="text-xl font-black tracking-tight text-white">
          Ani
          <span className="text-primary">
            Verse
          </span>
        </span>
        {showTagline && (
          <span
            lang="ja"
            className="mt-1 text-[9px] font-bold tracking-[0.45em] text-muted-foreground/70"
            style={{ fontFamily: JP_FONT_STACK }}
          >
            {KATAKANA_TAGLINE}
          </span>
        )}
      </span>
    </span>
  );
}

export default Logo;
