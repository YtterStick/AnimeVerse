import React, { createContext, useContext, useEffect } from "react";

interface LayoutContextType {
  tvMode: boolean;
  setTvMode: (enabled: boolean) => void;
  toggleTvMode: () => void;
}

const STORAGE_KEY = "aniverse:tv_mode";

const LayoutContext = createContext<LayoutContextType | undefined>(undefined);

const noop = () => {};

export function LayoutProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    try {
      document.documentElement.classList.remove("tv-mode");
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore in non-browser env
    }
  }, []);

  return (
    <LayoutContext.Provider
      value={{
        tvMode: false,
        setTvMode: noop,
        toggleTvMode: noop,
      }}
    >
      {children}
    </LayoutContext.Provider>
  );
}

export function useLayout() {
  const ctx = useContext(LayoutContext);
  if (!ctx) {
    throw new Error("useLayout must be used within a LayoutProvider");
  }
  return ctx;
}
