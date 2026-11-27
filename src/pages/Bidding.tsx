import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Database } from "@/integrations/supabase/types";
import { useBuyer } from "@/hooks/useBuyer";
import { NameGate } from "@/components/NameGate";
import { AuctionCard } from "@/components/AuctionCard";
import { PushOptIn } from "@/components/PushOptIn";
import { effectiveAuctionStatus } from "@/lib/auction";
import { SELLER_NAME, BID_DISCLAIMER } from "@/config";
import { useSearchParams } from "react-router-dom";
import { Gavel, ShieldAlert, Zap } from "lucide-react";
import AppLogo from "@/components/AppLogo";
import { toast } from "sonner";

type AuctionItem = Database["public"]["Tables"]["auction_items"]["Row"];

const ENDED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

const Bidding = () => {
  const { name, phone, sessionId, setIdentity } = useBuyer();
  const [editingProfile, setEditingProfile] = useState(false);
  const [items, setItems] = useState<AuctionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [cardPrices, setCardPrices] = useState<Record<string, number>>({});

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    let mounted = true;

    const fetchItems = async () => {
      const { data, error } = await supabase
        .from("auction_items")
        .select("*")
        .order("start_time", { ascending: true });
      if (mounted && data) setItems(data);
      if (error) console.error("Error fetching auctions:", error);
      setLoading(false);
    };

    fetchItems();

    const channel = supabase
      .channel("bidding-auction-items")
      .on("postgres_changes", { event: "*", schema: "public", table: "auction_items" }, (payload) => {
        setItems((prev) => {
          if (payload.eventType === "INSERT") return [...prev, payload.new as AuctionItem];
          if (payload.eventType === "UPDATE") {
            const next = payload.new as AuctionItem;
            return prev.some((i) => i.id === next.id) ? prev.map((i) => (i.id === next.id ? next : i)) : [...prev, next];
          }
          if (payload.eventType === "DELETE") return prev.filter((i) => i.id !== (payload.old as AuctionItem).id);
          return prev;
        });
      })
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, []);

  // Keeps scheduled -> live -> ended transitions (and winner fields) moving
  // forward even if nobody bids right at the boundary -- same pattern as the
  // release_expired_claims sweep on the storefront.
  useEffect(() => {
    const sweep = () => {
      supabase.rpc("sync_auction_statuses").then(({ error }) => {
        if (error) console.error("Error syncing auction statuses:", error);
      });
    };
    sweep();
    const interval = setInterval(sweep, 60_000);
    return () => clearInterval(interval);
  }, []);

  // Buy Now needs each card-linked auction's current sale price. Keyed off
  // the distinct set of source_card_ids (not `items` itself) so a realtime
  // bid update elsewhere doesn't retrigger this fetch.
  const sourceCardIds = useMemo(
    () => [...new Set(items.map((i) => i.source_card_id).filter((id): id is string => !!id))].sort().join(","),
    [items]
  );

  useEffect(() => {
    if (!sourceCardIds) return;
    supabase
      .from("cards")
      .select("id, price, sale_price")
      .in("id", sourceCardIds.split(","))
      .then(({ data, error }) => {
        if (error) { console.error("Error fetching card prices:", error); return; }
        if (!data) return;
        const map: Record<string, number> = {};
        for (const c of data) map[c.id] = Number(c.sale_price ?? c.price);
        setCardPrices(map);
      });
  }, [sourceCardIds]);

  const { live, scheduled, ended } = useMemo(() => {
    const live: AuctionItem[] = [];
    const scheduled: AuctionItem[] = [];
    const ended: AuctionItem[] = [];
    for (const item of items) {
      const status = effectiveAuctionStatus(item, now);
      if (status === "live") live.push(item);
      else if (status === "scheduled") scheduled.push(item);
      else if (status === "ended") ended.push(item);
    }
    scheduled.sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
    ended.sort((a, b) => new Date(b.end_time).getTime() - new Date(a.end_time).getTime());
    // Results only stay on the page for a week; older ones drop off the list.
    const cutoff = now - ENDED_RETENTION_MS;
    const recentEnded = ended.filter((i) => new Date(i.end_time).getTime() >= cutoff);
    return { live, scheduled, ended: recentEnded.slice(0, 30) };
  }, [items, now]);

  // Deep link support: ?auction=<id> scrolls to and highlights that item.
  const [searchParams, setSearchParams] = useSearchParams();
  const sharedAuctionId = searchParams.get("auction");
  useEffect(() => {
    if (!sharedAuctionId || loading) return;
    const shown = [...live, ...scheduled, ...ended].some((i) => i.id === sharedAuctionId);
    if (!shown) {
      toast.info("That auction is no longer available.");
    } else {
      requestAnimationFrame(() => {
        const el = document.getElementById(`auction-${sharedAuctionId}`);
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("ring-4", "ring-primary");
        setTimeout(() => el.classList.remove("ring-4", "ring-primary"), 3000);
      });
    }
    const next = new URLSearchParams(searchParams);
    next.delete("auction");
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedAuctionId, loading]);

  return (
    <div className="min-h-screen pb-16">
      <NameGate
        open={!name || !phone}
        initialName={name}
        description="Enter your name and phone to start bidding. If you win, we'll contact you on WhatsApp to complete your order."
        onSubmit={(n, p) => {
          setIdentity(n, p);
          toast.success(`Welcome, ${n}! 👋`, { description: "Good luck bidding!" });
        }}
      />
      <NameGate
        open={editingProfile}
        initialName={name}
        initialPhone={phone}
        title="Update your profile"
        description="Change the name and phone you're bidding under."
        onCancel={() => setEditingProfile(false)}
        onSubmit={(n, p) => {
          setIdentity(n, p);
          setEditingProfile(false);
          toast.success(`Updated to ${n}`);
        }}
      />

      <header className="relative overflow-hidden border-b border-border">
        <div className="absolute inset-0 gradient-hero opacity-30" />
        <div className="relative container py-5 md:py-12">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-10 h-10 rounded-xl gradient-gold flex items-center justify-center shadow-glow">
              <AppLogo className="w-full h-full" alt={`${SELLER_NAME} Logo`} />
            </div>
            <span className="font-display font-bold tracking-wide text-base uppercase text-foreground">{SELLER_NAME}</span>
          </div>
          <h1 className="text-2xl md:text-5xl font-black text-balance">
            Live <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">Bidding</span>
          </h1>
          <p className="text-muted-foreground mt-1.5 max-w-xl text-sm md:text-base">
            Highest bid when the clock hits zero wins.
          </p>
          {name && (
            <div className="flex flex-wrap items-center gap-2 mt-4">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-muted border border-border w-fit">
                <Zap className="w-3.5 h-3.5 text-primary" />
                <span className="text-sm">Bidder: <strong>{name}</strong></span>
                <button onClick={() => setEditingProfile(true)} className="text-xs text-muted-foreground hover:text-foreground underline ml-1">change</button>
              </div>
              <PushOptIn sessionId={sessionId} />
            </div>
          )}
        </div>
      </header>

      <main className="container py-5 space-y-6">
        <details className="group rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-foreground">
          <summary className="flex cursor-pointer list-none items-center gap-2.5 font-semibold min-h-[24px]">
            <ShieldAlert className="w-4 h-4 shrink-0 text-warning" />
            Bid responsibly — a bid is a commitment to pay
            <span className="ml-auto text-xs text-muted-foreground group-open:hidden">Details</span>
          </summary>
          <p className="mt-2 text-muted-foreground">{BID_DISCLAIMER}</p>
        </details>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="aspect-[4/3] rounded-2xl bg-muted animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-20 text-muted-foreground">
            <Gavel className="w-12 h-12 mx-auto mb-3 opacity-40" />
            <p className="text-lg">No auctions yet. Check back soon!</p>
          </div>
        ) : (
          <>
            {live.length > 0 && (
              <Section title={`Live Now (${live.length})`} live>
                {live.map((item, i) => (
                  <AuctionCard
                    key={item.id}
                    featured={i === 0}
                    item={item}
                    sessionId={sessionId}
                    buyerName={name}
                    buyerPhone={phone}
                    buyNowPrice={item.source_card_id ? cardPrices[item.source_card_id] : undefined}
                  />
                ))}
              </Section>
            )}
            {scheduled.length > 0 && (
              <Section title={`Upcoming (${scheduled.length})`}>
                {scheduled.map((item) => (
                  <AuctionCard
                    key={item.id}
                    item={item}
                    sessionId={sessionId}
                    buyerName={name}
                    buyerPhone={phone}
                    buyNowPrice={item.source_card_id ? cardPrices[item.source_card_id] : undefined}
                  />
                ))}
              </Section>
            )}
            {ended.length > 0 && (
              <Section title="Ended this week" compact>
                {ended.map((item) => (
                  <AuctionCard
                    key={item.id}
                    item={item}
                    sessionId={sessionId}
                    buyerName={name}
                    buyerPhone={phone}
                    buyNowPrice={item.source_card_id ? cardPrices[item.source_card_id] : undefined}
                  />
                ))}
              </Section>
            )}
          </>
        )}
      </main>
    </div>
  );
};

function Section({ title, children, live = false, compact = false }: { title: string; children: React.ReactNode; live?: boolean; compact?: boolean }) {
  return (
    <div>
      <h2 className="text-lg font-bold mb-3 flex items-center gap-2">
        {live && <span className="w-2.5 h-2.5 rounded-full bg-live motion-safe:animate-pulse" />}
        {title}
      </h2>
      <div className={compact ? "grid grid-cols-1 lg:grid-cols-2 gap-2.5" : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"}>{children}</div>
    </div>
  );
}

export default Bidding;
