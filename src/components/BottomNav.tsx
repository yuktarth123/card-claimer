import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Store, Gavel, PackageOpen, Trophy, type LucideIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

interface Tab {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Pathname prefixes that should light this tab up. */
  match: string[];
  liveKey?: "auctions" | "breaks";
}

// "Shop" owns the hub plus every category page; Auctions and Breaks get their
// own tabs so the highlighted tab always matches the page you're on.
const TABS: Tab[] = [
  { to: "/", label: "Shop", icon: Store, match: ["/singles", "/slabs", "/sealed", "/accessories"] },
  { to: "/bidding", label: "Auctions", icon: Gavel, match: ["/bidding"], liveKey: "auctions" },
  { to: "/breaks", label: "Breaks", icon: PackageOpen, match: ["/breaks"], liveKey: "breaks" },
  { to: "/leaderboard", label: "Ranks", icon: Trophy, match: ["/leaderboard"] },
];

// Routes that render without the tab bar (admin tooling, embeddable chat).
const HIDDEN_ON = [/^\/admin/, /^\/breaks\/[^/]+\/chat$/];

/**
 * One head-only count per live table, refetched on navigation. Deliberately no
 * realtime subscription: a nav bar on every page would multiply channels and
 * egress, and a dot that is at most one navigation stale is plenty.
 */
function useLiveFlags(pathname: string) {
  const [live, setLive] = useState({ auctions: false, breaks: false });
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      supabase.from("auction_items").select("id", { count: "exact", head: true }).eq("status", "live"),
      supabase.from("box_breaks").select("id", { count: "exact", head: true }).eq("status", "live"),
    ])
      .then(([a, b]) => {
        if (!cancelled) setLive({ auctions: (a.count ?? 0) > 0, breaks: (b.count ?? 0) > 0 });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pathname]);
  return live;
}

export function BottomNav() {
  const { pathname } = useLocation();
  const live = useLiveFlags(pathname);
  const hidden = HIDDEN_ON.some((re) => re.test(pathname));

  // Reserve room for the fixed bar so page content is never covered by it.
  useEffect(() => {
    if (hidden) return;
    document.body.classList.add("has-nav");
    return () => document.body.classList.remove("has-nav");
  }, [hidden]);

  if (hidden) return null;

  const isActive = (tab: Tab) =>
    tab.to === "/"
      ? pathname === "/" || tab.match.some((m) => pathname.startsWith(m))
      : tab.match.some((m) => pathname.startsWith(m));

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-card/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex h-[var(--nav-height)] max-w-2xl items-stretch">
        {TABS.map((tab) => {
          const active = isActive(tab);
          const showLive = tab.liveKey ? live[tab.liveKey] : false;
          return (
            <li key={tab.to} className="flex-1">
              <NavLink
                to={tab.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="relative">
                  <tab.icon className="h-5 w-5" strokeWidth={active ? 2.4 : 2} />
                  {showLive && (
                    <span
                      aria-label="Live now"
                      className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full bg-live motion-safe:animate-pulse"
                    />
                  )}
                </span>
                {tab.label}
                {active && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-primary" />}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
