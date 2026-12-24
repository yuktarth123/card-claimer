import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { Store, Gavel, PackageOpen, Trophy, MapPin, type LucideIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import AppLogo from "@/components/AppLogo";
import { SELLER_NAME } from "@/config";
import { useBuyer } from "@/hooks/useBuyer";
import { trackEvent } from "@/lib/analytics";
import { AddressManagerDialog, type BuyerAddress } from "@/components/AddressManagerDialog";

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
  { to: "/", label: "Shop", icon: Store, match: ["/singles", "/slabs", "/sealed", "/accessories", "/item"] },
  { to: "/bidding", label: "Auctions", icon: Gavel, match: ["/bidding"], liveKey: "auctions" },
  { to: "/breaks", label: "Breaks", icon: PackageOpen, match: ["/breaks"], liveKey: "breaks" },
  { to: "/leaderboard", label: "Ranks", icon: Trophy, match: ["/leaderboard"] },
];

// Routes that render without the tab bar (admin tooling, embeddable chat).
const HIDDEN_ON = [/^\/admin/, /^\/breaks\/[^/]+\/chat$/];

const liveFetch: () => Promise<LiveFlags> = () =>
  Promise.all([
    supabase.from("auction_items").select("id", { count: "exact", head: true }).eq("status", "live"),
    supabase.from("box_breaks").select("id", { count: "exact", head: true }).eq("status", "live"),
  ]).then(
    ([a, b]) => ({ auctions: (a.count ?? 0) > 0, breaks: (b.count ?? 0) > 0 }),
    () => ({ auctions: false, breaks: false })
  );

type LiveFlags = { auctions: boolean; breaks?: boolean };
let inflight: { path: string; p: Promise<LiveFlags> } | null = null;

/**
 * One head-only count per live table, refetched on navigation. Deliberately no
 * realtime subscription (a nav on every page would multiply channels and
 * egress). The top nav and the bottom nav share one request per navigation.
 */
function fetchLiveFlags(path: string): Promise<LiveFlags> {
  if (inflight?.path === path) return inflight.p;
  const p = liveFetch();
  inflight = { path, p };
  return p;
}

function useLiveFlags(pathname: string): LiveFlags {
  const [live, setLive] = useState<LiveFlags>({ auctions: false, breaks: false });
  useEffect(() => {
    let cancelled = false;
    fetchLiveFlags(pathname).then((flags) => {
      if (!cancelled) setLive(flags);
    });
    return () => {
      cancelled = true;
    };
  }, [pathname]);
  return live;
}

const isTabActive = (tab: Tab, pathname: string) =>
  tab.to === "/"
    ? pathname === "/" || tab.match.some((m) => pathname.startsWith(m))
    : tab.match.some((m) => pathname.startsWith(m));

/** Shared trigger + lazy address-book modal so trainers can save addresses before a drop goes live. */
function AddressesButton({ variant }: { variant: "top" | "bottom" }) {
  const { sessionId, name, phone } = useBuyer();
  const [open, setOpen] = useState(false);
  const [addresses, setAddresses] = useState<BuyerAddress[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !sessionId) return;
    let cancelled = false;
    (supabase as any)
      .rpc("list_buyer_addresses", { _session_id: sessionId })
      .then(({ data }: { data: BuyerAddress[] | null }) => {
        if (cancelled || !data) return;
        setAddresses(data);
        if (data.length > 0) {
          const def = data.find((a) => a.is_default) ?? data[0];
          setSelectedId((prev) => prev ?? def.id);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, sessionId]);

  return (
    <>
      {variant === "top" ? (
        <button
          type="button"
          onClick={() => {
            trackEvent("address_open", { metadata: { variant: "top" } });
            setOpen(true);
          }}
          className="relative flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <MapPin className="h-4 w-4" strokeWidth={2} />
          Addresses
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            trackEvent("address_open", { metadata: { variant: "bottom" } });
            setOpen(true);
          }}
          className="relative flex h-full w-full min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          <MapPin className="h-5 w-5" strokeWidth={2} />
          Addresses
        </button>
      )}
      <AddressManagerDialog
        open={open}
        onOpenChange={setOpen}
        sessionId={sessionId}
        defaultName={name}
        defaultPhone={phone}
        addresses={addresses}
        selectedId={selectedId}
        onSelect={(addr) => setSelectedId(addr.id)}
        onChanged={setAddresses}
      />
    </>
  );
}

/** Desktop/tablet-landscape top bar. Phones get <BottomNav /> instead. */
export function TopNav() {
  const { pathname } = useLocation();
  const live = useLiveFlags(pathname);
  if (HIDDEN_ON.some((re) => re.test(pathname))) return null;
  return (
    <header className="sticky top-0 z-50 hidden border-b border-border bg-background/95 backdrop-blur md:block">
      <div className="container flex h-16 items-center gap-8">
        <NavLink to="/" className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg gradient-gold shadow-glow">
            <AppLogo className="h-full w-full" alt={`${SELLER_NAME} Logo`} />
          </div>
          <span className="font-display text-base font-bold uppercase tracking-wide">{SELLER_NAME}</span>
        </NavLink>
        <nav aria-label="Primary" className="ml-auto flex items-center gap-1">
          {TABS.map((tab) => {
            const active = isTabActive(tab, pathname);
            const showLive = tab.liveKey ? Boolean(live[tab.liveKey]) : false;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors",
                  active ? "bg-primary/15 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                <tab.icon className="h-4 w-4" strokeWidth={active ? 2.4 : 2} />
                {tab.label}
                {showLive && <span aria-label="Live now" className="h-2 w-2 rounded-full bg-live motion-safe:animate-pulse" />}
              </NavLink>
            );
          })}
          <AddressesButton variant="top" />
        </nav>
      </div>
    </header>
  );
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

  const isActive = (tab: Tab) => isTabActive(tab, pathname);

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="mx-auto flex h-[var(--nav-height)] max-w-2xl items-stretch">
        {TABS.map((tab) => {
          const active = isActive(tab);
          const showLive = tab.liveKey ? Boolean(live[tab.liveKey]) : false;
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
        <li className="flex-1">
          <AddressesButton variant="bottom" />
        </li>
      </ul>
    </nav>
  );
}
