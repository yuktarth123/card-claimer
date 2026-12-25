import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Database } from "@/integrations/supabase/types";
import { NameGate } from "@/components/NameGate";
import { useBuyer } from "@/hooks/useBuyer";
import { toast } from "sonner";
import { Zap, Trophy, PackageOpen, Gavel, Clock } from "lucide-react";
import CountdownTimer from "@/components/CountdownTimer";
import { CURRENCY, SELLER_NAME } from "@/config";
import AppLogo from "@/components/AppLogo";
import PromoBar from "@/components/PromoBar";
import PwaInstallBanner from "@/components/PwaInstallBanner";
import InstagramReviewsSection from "@/components/InstagramReviewsSection";
import { RecentlySoldSlider } from "@/components/RecentlySoldSlider";
import { CATEGORY_META, CATEGORY_ORDER } from "@/lib/categoryMeta";
import { isComingSoon } from "@/lib/inventory";

// Only the columns needed to compute per-category stock counts and the
// aggregate "Total Listed" value -- the hub is a navigation landing page,
// not a product grid, so it never needs images/media/description columns.
type CountRow = Pick<Database["public"]["Tables"]["cards"]["Row"], "item_type" | "quantity_available" | "price" | "status">;

const Index = () => {
  const { name, phone, setIdentity } = useBuyer();
  const [editingProfile, setEditingProfile] = useState(false);
  const [rows, setRows] = useState<CountRow[]>([]);
  const [isSaleLive, setIsSaleLive] = useState(false);
  const [saleStartTime, setSaleStartTime] = useState<string | null>(null);
  const [liveBreaksCount, setLiveBreaksCount] = useState(0);
  const [liveAuctionsCount, setLiveAuctionsCount] = useState(0);

  const fetchCounts = async () => {
    const { data, error } = await supabase
      .from("cards")
      .select("item_type, quantity_available, price, status")
      .gt("quantity_available", 0);
    if (data) setRows(data);
    if (error) console.error("Error fetching listing counts:", error);
  };

  const fetchExtraCounts = async () => {
    const [breaksResult, auctionsResult] = await Promise.all([
      supabase.from("box_breaks").select("id", { count: "exact", head: true }).eq("status", "live"),
      supabase.from("auction_items").select("id", { count: "exact", head: true }).eq("status", "live"),
    ]);
    setLiveBreaksCount(breaksResult.count ?? 0);
    setLiveAuctionsCount(auctionsResult.count ?? 0);
  };

  useEffect(() => {
    let mounted = true;

    const fetchInitialData = async () => {
      await Promise.all([fetchCounts(), fetchExtraCounts()]);

      const { data: settingsData, error: settingsError } = await supabase
        .from("app_settings")
        .select("sale_start_time")
        .eq("id", 1)
        .single();

      if (mounted) {
        if (settingsError && settingsError.code !== "PGRST116") {
          console.error("Error fetching app settings:", settingsError);
          toast.error("Failed to load sale settings.");
        } else if (settingsData?.sale_start_time) {
          setSaleStartTime(settingsData.sale_start_time);
          setIsSaleLive(new Date() >= new Date(settingsData.sale_start_time));
        } else {
          setSaleStartTime(null);
          setIsSaleLive(false);
        }
      }
    };

    fetchInitialData();
    let countsTimer: ReturnType<typeof setTimeout> | undefined;

    // Counts are cheap to refetch outright on any change rather than
    // patching the row list incrementally -- this query only pulls 3 columns.
    const cardsChannel = supabase
      .channel("hub-cards-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "cards" }, () => {
        // Debounced: during a busy sale every claim fires this for every open
        // hub tab, and each refetch re-downloads the whole table.
        if (countsTimer) clearTimeout(countsTimer);
        countsTimer = setTimeout(fetchCounts, 10_000);
      })
      .subscribe();

    const settingsChannel = supabase
      .channel("hub-settings-changes")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "app_settings", filter: "id=eq.1" },
        (payload) => {
          const newSaleStartTime = (payload.new as Database["public"]["Tables"]["app_settings"]["Row"]).sale_start_time;
          setSaleStartTime(newSaleStartTime);
          setIsSaleLive(newSaleStartTime ? new Date() >= new Date(newSaleStartTime) : false);
        }
      )
      .subscribe();

    const breaksChannel = supabase
      .channel("hub-breaks-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "box_breaks" }, () => {
        fetchExtraCounts();
      })
      .subscribe();

    const auctionsChannel = supabase
      .channel("hub-auctions-changes")
      .on("postgres_changes", { event: "*", schema: "public", table: "auction_items" }, () => {
        fetchExtraCounts();
      })
      .subscribe();

    return () => {
      mounted = false;
      if (countsTimer) clearTimeout(countsTimer);
      supabase.removeChannel(cardsChannel);
      supabase.removeChannel(settingsChannel);
      supabase.removeChannel(breaksChannel);
      supabase.removeChannel(auctionsChannel);
    };
  }, []);

  const countsByType = useMemo(() => {
    const map: Record<string, { available: number; comingSoon: number; total: number }> = {};
    for (const r of rows) {
      if (!map[r.item_type]) map[r.item_type] = { available: 0, comingSoon: 0, total: 0 };
      map[r.item_type].total += 1;
      if (isComingSoon(r)) {
        map[r.item_type].comingSoon += 1;
      } else if (r.quantity_available > 0) {
        map[r.item_type].available += 1;
      }
    }
    return map;
  }, [rows]);

  const availableCount = useMemo(
    () => rows.filter((r) => !isComingSoon(r) && r.quantity_available > 0).length,
    [rows]
  );
  const comingSoonCount = useMemo(() => rows.filter((r) => isComingSoon(r)).length, [rows]);
  const totalListedValue = useMemo(
    () => rows.reduce((sum, r) => sum + Number(r.price) * r.quantity_available, 0),
    [rows]
  );

  return (
    <div className="min-h-screen pb-16">
      <NameGate
        open={!name || !phone}
        initialName={name}
        onSubmit={(n, p) => {
          const wasReturning = Boolean(name);
          setIdentity(n, p);
          toast.success(wasReturning ? `Thanks, ${n}!` : `Welcome, ${n}! 👋`, {
            description: isSaleLive ? "The sale is live — start claiming!" : "Get ready, the sale starts soon.",
          });
        }}
      />
      <NameGate
        open={editingProfile}
        initialName={name}
        initialPhone={phone}
        title="Update your profile"
        description="Change the name and phone you're claiming under."
        onCancel={() => setEditingProfile(false)}
        onSubmit={(n, p) => {
          setIdentity(n, p);
          setEditingProfile(false);
          toast.success(`Updated to ${n}`);
        }}
      />
      <PwaInstallBanner />

      {/* Hero */}
      <header className="relative overflow-hidden border-b border-border">
        <div className="absolute inset-0 gradient-hero opacity-30" />
        <div className="relative container py-5 md:py-12">
          <div className="flex items-center justify-between gap-2 mb-2 md:hidden">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl gradient-gold flex items-center justify-center shadow-glow shrink-0">
                <AppLogo className="w-full h-full" alt={`${SELLER_NAME} Logo`} />
              </div>
              <span className="font-display font-bold tracking-wide text-base uppercase text-foreground">
                {SELLER_NAME}
              </span>
            </div>
          </div>
          <h1 className="text-2xl md:text-5xl font-black text-balance">
            Pokémon Cards <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">Live Sale</span>
          </h1>
          <p className="text-muted-foreground mt-1.5 max-w-xl text-sm md:text-base">
            {isSaleLive
              ? "First come, first served while stock lasts."
              : "Get ready! Preview the cards now, the live sale starts soon."}
          </p>
          <div className="flex flex-wrap items-center gap-2 mt-4">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-success/15 border border-success/30">
              <span className="w-2 h-2 rounded-full bg-success animate-pulse" />
              <span className="text-sm font-semibold text-success">{availableCount} listings in stock</span>
            </div>
            {comingSoonCount > 0 && (
              <Link
                to="/sealed?status=coming_soon"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 hover:bg-amber-500/25 transition"
              >
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-sm font-semibold text-amber-300">{comingSoonCount} coming soon</span>
              </Link>
            )}
            {!isSaleLive && saleStartTime && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/15 border border-primary/30">
                <CountdownTimer targetDate={saleStartTime} onCountdownEnd={() => setIsSaleLive(true)} className="text-primary" />
              </div>
            )}
            {!isSaleLive && !saleStartTime && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/15 border border-primary/30">
                <span className="text-sm font-semibold text-primary">Sale time not set yet!</span>
              </div>
            )}
            {name && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-muted border border-border">
                <Zap className="w-3.5 h-3.5 text-primary" />
                <span className="text-sm">Trainer: <strong>{name}</strong></span>
                <button onClick={() => setEditingProfile(true)} className="text-xs text-muted-foreground hover:text-foreground underline ml-1">change</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="container py-6">
        <h2 className="text-lg font-bold mb-3">Shop by category</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
          {CATEGORY_ORDER.map((itemType) => {
            const meta = CATEGORY_META[itemType];
            const counts = countsByType[itemType] ?? { available: 0, comingSoon: 0, total: 0 };
            return (
              <Link
                key={itemType}
                to={meta.route}
                className="group flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 hover:border-primary/50 hover:shadow-glow transition"
              >
                <div className="w-12 h-12 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center group-hover:bg-primary/25 transition">
                  <meta.icon className="w-6 h-6 text-primary" />
                </div>
                <div>
                  <p className="font-display font-bold text-lg">{meta.label}</p>
                  <p className="hidden sm:block text-sm text-muted-foreground mt-1">{meta.description}</p>
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-2">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-success/15 border border-success/30 text-xs font-semibold text-success">
                    <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                    {counts.available} in stock
                  </span>
                  {counts.comingSoon > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-semibold text-amber-300">
                      <Clock className="w-3 h-3" />
                      {counts.comingSoon} soon
                    </span>
                  )}
                </div>
              </Link>
            );
          })}

          <Link
            to="/breaks"
            className="group flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 hover:border-primary/50 hover:shadow-glow transition"
          >
            <div className="w-12 h-12 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center group-hover:bg-primary/25 transition">
              <PackageOpen className="w-6 h-6 text-primary" />
            </div>
            <div>
              <p className="font-display font-bold text-lg">Box Breaks</p>
              <p className="hidden sm:block text-sm text-muted-foreground mt-1">Live-streamed pack breaks — claim a numbered slot and watch it opened live.</p>
            </div>
            <div className="mt-auto flex items-center gap-2 pt-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-success/15 border border-success/30 text-xs font-semibold text-success">
                <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                {liveBreaksCount} live now
              </span>
            </div>
          </Link>

          <Link
            to="/bidding"
            className="group flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 hover:border-accent/50 hover:shadow-glow transition"
          >
            <div className="w-12 h-12 rounded-xl bg-accent/15 border border-accent/30 flex items-center justify-center group-hover:bg-accent/25 transition">
              <Gavel className="w-6 h-6 text-accent" />
            </div>
            <div>
              <p className="font-display font-bold text-lg">Bidding</p>
              <p className="hidden sm:block text-sm text-muted-foreground mt-1">Bid on featured cards — highest bid when the timer ends wins.</p>
            </div>
            <div className="mt-auto flex items-center gap-2 pt-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-success/15 border border-success/30 text-xs font-semibold text-success">
                <span className="w-1.5 h-1.5 rounded-full bg-success animate-pulse" />
                {liveAuctionsCount} live now
              </span>
            </div>
          </Link>
        </div>

        <RecentlySoldSlider className="mt-8" />

        <InstagramReviewsSection className="mt-8" />

        <PromoBar className="mt-8" />
      </main>
    </div>
  );
};

export default Index;
