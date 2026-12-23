import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

interface NativeTvBridge {
  isAndroidTv?: () => boolean;
  exitFullscreenPortrait?: () => void;
}

export function isAndroidTvRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (window as Window & { AniVerseNative?: NativeTvBridge }).AniVerseNative;
  try {
    if (bridge?.isAndroidTv?.()) return true;
  } catch {
    // Ignore bridge errors
  }
  return window.location.pathname.startsWith("/tv");
}

export function isNativeAndroidTv(): boolean {
  if (typeof window === "undefined") return false;
  const bridge = (window as Window & { AniVerseNative?: NativeTvBridge }).AniVerseNative;
  try {
    return Boolean(bridge?.isAndroidTv?.());
  } catch {
    return false;
  }
}

function getFocusableElements(): HTMLElement[] {
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>('[data-tv-focusable="true"]')
  );
  return nodes.filter((el) => {
    if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && el.offsetParent !== null;
  });
}

function focusElement(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({
    behavior: "smooth",
    block: "nearest",
    inline: "center",
  });
}

interface UseTvNavigationOptions {
  enabled?: boolean;
  onBack?: () => boolean | void;
  disableArrows?: boolean;
}

/**
 * Spatial D-pad / TV remote navigation hook for /tv routes.
 * Handles ArrowUp / ArrowDown / ArrowLeft / ArrowRight, Enter, Backspace/Escape,
 * and native Android TV `aniverse:tv-back` events.
 */
export function useTvNavigation(options: UseTvNavigationOptions = {}) {
  const { enabled = true, onBack, disableArrows = false } = options;
  const navigate = useNavigate();

  useEffect(() => {
    if (!enabled) return;

    const handleBack = (): boolean => {
      if (onBack) {
        const handled = onBack();
        if (handled !== false) return true;
      }
      const path = window.location.pathname.replace(/\/+$/, "");
      if (path !== "/tv") {
        navigate(-1);
        return true;
      }
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!window.location.pathname.startsWith("/tv")) return;

      const active = document.activeElement as HTMLElement | null;
      const isTextInput =
        active &&
        (active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.isContentEditable);

      if (e.key === "Backspace" || e.key === "Escape" || e.key === "GoBack") {
        if (isTextInput && e.key === "Backspace") {
          return;
        }
        const handled = handleBack();
        if (handled) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      if (disableArrows || e.defaultPrevented) return;

      const isArrow =
        e.key === "ArrowUp" ||
        e.key === "ArrowDown" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight";

      if (!isArrow) return;

      // Allow cursor movement inside an active text input for Left/Right
      if (isTextInput && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        return;
      }

      const focusables = getFocusableElements();
      if (focusables.length === 0) return;

      const current =
        active && active.getAttribute("data-tv-focusable") === "true"
          ? active
          : null;

      if (!current) {
        const auto =
          focusables.find((el) => el.getAttribute("data-tv-autofocus") === "true") ||
          focusables[0];
        e.preventDefault();
        focusElement(auto);
        return;
      }

      const curRect = current.getBoundingClientRect();
      const curCx = curRect.left + curRect.width / 2;
      const curCy = curRect.top + curRect.height / 2;
      const curRow = current.getAttribute("data-tv-row");
      const curIsNav = current.getAttribute("data-tv-nav") === "true";

      let bestEl: HTMLElement | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      for (const cand of focusables) {
        if (cand === current) continue;
        const rect = cand.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = cx - curCx;
        const dy = cy - curCy;
        const candRow = cand.getAttribute("data-tv-row");
        const candIsNav = cand.getAttribute("data-tv-nav") === "true";

        // Filter candidates strictly in the pressed direction (with tiny tolerance)
        if (e.key === "ArrowRight" && dx <= 8) continue;
        if (e.key === "ArrowLeft" && dx >= -8) continue;
        if (e.key === "ArrowDown" && dy <= 8) continue;
        if (e.key === "ArrowUp" && dy >= -8) continue;

        let primary = 0;
        let secondary = 0;
        let penalty = 0;

        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          primary = Math.abs(dx);
          secondary = Math.abs(dy);

          // Strongly prefer staying in the same row when moving horizontally
          if (curRow && candRow === curRow) {
            penalty -= 10000;
          } else if (curRow && candRow !== curRow && !(e.key === "ArrowLeft" && candIsNav)) {
            penalty += 2500;
          }

          // Going left from a row can cleanly enter the sidebar
          if (e.key === "ArrowLeft" && !curIsNav && candIsNav) {
            penalty -= 500;
          }
          // Going right from sidebar prefers leaving sidebar
          if (e.key === "ArrowRight" && curIsNav && candIsNav) {
            continue;
          }
          // Avoid jumping wildly diagonally
          if (secondary > curRect.height * 1.4 && !candIsNav) {
            penalty += 1500;
          }
        } else {
          primary = Math.abs(dy);
          secondary = Math.abs(dx);

          // When inside sidebar, keep vertical navigation inside sidebar
          if (curIsNav && !candIsNav) {
            penalty += 5000;
          } else if (!curIsNav && candIsNav) {
            penalty += 5000;
          }

          // Prefer jumping to another row instead of staying in the same row
          if (curRow && candRow === curRow) {
            penalty += 3000;
          }
        }

        const score = primary + secondary * 2.2 + penalty;
        if (score < bestScore) {
          bestScore = score;
          bestEl = cand;
        }
      }

      if (bestEl) {
        e.preventDefault();
        focusElement(bestEl);
      }
    };

    const onNativeTvBack = (e: Event) => {
      const handled = handleBack();
      if (handled) {
        const custom = e as CustomEvent<{ handled?: boolean }>;
        if (custom.detail && typeof custom.detail === "object") {
          custom.detail.handled = true;
        }
        e.preventDefault();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("aniverse:tv-back", onNativeTvBack);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("aniverse:tv-back", onNativeTvBack);
    };
  }, [enabled, onBack, disableArrows, navigate]);
}
