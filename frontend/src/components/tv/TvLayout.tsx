import { useEffect } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Bookmark, Film, History, Home, Search } from "lucide-react";
import { LogoMark } from "@/components/shared/Logo";
import { useTvNavigation } from "./useTvNavigation";

const NAV_ITEMS = [
  { to: "/tv", label: "Home", icon: Home, end: true },
  { to: "/tv/search", label: "Search", icon: Search, end: false },
  { to: "/tv/movies", label: "Movies", icon: Film, end: false },
  { to: "/tv/watchlist", label: "Watchlist", icon: Bookmark, end: false },
  { to: "/tv/history", label: "History", icon: History, end: false },
];

export function TvLayout() {
  const location = useLocation();
  const isWatchRoute = location.pathname.startsWith("/tv/watch/");

  // Watch page manages its own D-pad / remote bindings
  useTvNavigation({ enabled: !isWatchRoute });

  useEffect(() => {
    document.documentElement.classList.add("tv-shell-active");
    return () => {
      document.documentElement.classList.remove("tv-shell-active");
    };
  }, []);

  if (isWatchRoute) {
    return (
      <div className="tv-shell fixed inset-0 bg-black text-white overflow-hidden">
        <Outlet />
      </div>
    );
  }

  return (
    <div className="tv-shell min-h-screen bg-[#09090d] text-white flex relative">
      {/* Collapsible Left TV Sidebar Rail */}
      <aside
        aria-label="TV Navigation"
        className="group/rail fixed inset-y-0 left-0 z-40 w-[88px] focus-within:w-[250px] hover:w-[250px] transition-[width] duration-200 ease-out border-r border-white/[0.08] bg-[#0c0c12]/95 py-[4vh] px-3 flex flex-col gap-3 overflow-hidden shadow-2xl"
      >
        {/* Brand */}
        <div className="flex items-center gap-3.5 px-2.5 pb-6 mb-2 border-b border-white/[0.06] shrink-0">
          <LogoMark size={42} className="shrink-0" />
          <div className="opacity-0 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 transition-opacity duration-150 whitespace-nowrap overflow-hidden">
            <p className="text-xl font-black tracking-tight text-white leading-none">
              AniVerse
            </p>
            <p className="text-xs font-bold tracking-[0.2em] text-primary uppercase mt-1">
              TV
            </p>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex flex-col gap-2.5 flex-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              data-tv-focusable="true"
              data-tv-nav="true"
              className={({ isActive }) =>
                `tv-focusable-btn flex items-center gap-4 h-14 px-3.5 rounded-xl whitespace-nowrap transition-all duration-150 outline-none ${
                  isActive
                    ? "bg-primary/20 text-white border border-primary/50"
                    : "text-white/70 hover:text-white hover:bg-white/[0.07] border border-transparent"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`w-7 h-7 flex items-center justify-center shrink-0 ${
                      isActive ? "text-primary" : "text-current"
                    }`}
                  >
                    <Icon className="w-7 h-7" />
                  </span>
                  <span className="text-lg font-semibold opacity-0 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 transition-opacity duration-150">
                    {label}
                  </span>
                  {isActive && (
                    <span className="ml-auto w-2 h-2 rounded-full bg-primary opacity-0 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 shrink-0" />
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="px-3 pt-4 border-t border-white/[0.06] opacity-0 group-focus-within/rail:opacity-100 group-hover/rail:opacity-100 transition-opacity duration-150 whitespace-nowrap">
          <p className="text-xs text-white/40 font-medium">Use D-pad • Back to exit</p>
        </div>
      </aside>

      {/* Main Content Area with TV Overscan Safe Area */}
      <main className="flex-1 min-w-0 pl-[calc(88px+3.5vw)] pr-[4vw] py-[3.5vh]">
        <Outlet />
      </main>
    </div>
  );
}

export default TvLayout;
