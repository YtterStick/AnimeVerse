// Google Identity Services (GIS) lazy loader & PKCE-style SHA-256 nonce helper
// Allows web users to sign in directly via Google's SDK + Supabase signInWithIdToken(),
// showing AniVerse / anime-verse-ytter.pages.dev instead of *.supabase.co.

export const GOOGLE_WEB_CLIENT_ID = (
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  "1040578733645-1rdifhm3712i68pdvo51rqdhi0e9ldrf.apps.googleusercontent.com"
).trim();

export interface GoogleCredentialResponse {
  credential: string;
  select_by?: string;
}

export interface GoogleAccountsId {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    nonce?: string;
    ux_mode?: "popup" | "redirect";
    context?: "signin" | "signup" | "use";
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    itp_support?: boolean;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      type?: "standard" | "icon";
      theme?: "outline" | "filled_blue" | "filled_black";
      size?: "large" | "medium" | "small";
      text?: "signin_with" | "signup_with" | "continue_with" | "signin";
      shape?: "rectangular" | "pill" | "circle" | "square";
      logo_alignment?: "left" | "center";
      width?: number | string;
    }
  ) => void;
  cancel: () => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

export async function generateGoogleNonce(): Promise<{
  rawNonce: string;
  hashedNonce: string;
}> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const rawNonce = btoa(String.fromCharCode(...bytes));
  const encodedNonce = new TextEncoder().encode(rawNonce);
  const hashBuffer = await crypto.subtle.digest("SHA-256", encodedNonce);
  const hashedNonce = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return { rawNonce, hashedNonce };
}

let gisLoadPromise: Promise<GoogleAccountsId> | null = null;

export function loadGoogleIdentityScript(timeoutMs = 4500): Promise<GoogleAccountsId> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window unavailable"));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google.accounts.id);
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<GoogleAccountsId>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      gisLoadPromise = null;
      reject(new Error("Google Identity script load timed out"));
    }, timeoutMs);

    const finish = () => {
      window.clearTimeout(timer);
      const api = window.google?.accounts?.id;
      if (api) {
        resolve(api);
      } else {
        gisLoadPromise = null;
        reject(new Error("Google Identity API not available"));
      }
    };

    const fail = () => {
      window.clearTimeout(timer);
      gisLoadPromise = null;
      reject(new Error("Failed to load Google Identity script"));
    };

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      if (window.google?.accounts?.id) {
        finish();
      } else {
        existing.addEventListener("load", finish, { once: true });
        existing.addEventListener("error", fail, { once: true });
      }
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = finish;
    script.onerror = fail;
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}
