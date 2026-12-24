import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useBuyer } from "@/hooks/useBuyer";
import { NameGate } from "@/components/NameGate";
import { CheckoutSheet } from "@/components/CheckoutSheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import AppLogo from "@/components/AppLogo";
import { toast } from "sonner";
import {
  ChevronLeft,
  Clock,
  Mail,
  Sparkles,
  Award,
  Share2,
  Minus,
  Plus,
  Truck,
  Loader2,
  Package,
  Users,
} from "lucide-react";
import {
  COMING_SOON_BADGE_LABEL,
  COMING_SOON_BUTTON_LABEL,
  ITEM_TYPES,
  NIGHT_UPC_PREORDER_IDS,
  NIGHT_UPC_PREORDER_NOTE,
  PREORDER_SHIPPING_TEXT,
  SELLER_NAME,
} from "@/config";
import { CATEGORY_META } from "@/lib/categoryMeta";
import { formatInr, isComingSoon, shouldMaskPrice } from "@/lib/inventory";
import { trackEvent } from "@/lib/analytics";
import { NotifyMeDialog } from "@/components/NotifyMeDialog";
import { cn } from "@/lib/utils";

type Card = Database["public"]["Tables"]["cards"]["Row"];
type Claim = Database["public"]["Tables"]["claims"]["Row"];
type ItemType = keyof typeof CATEGORY_META;

const ProductDetail = () => {
  const { id } = useParams<{ id: string }>();
  const { name, phone, sessionId, setIdentity } = useBuyer();
  const [card, setCard] = useState<Card | null>(null);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSaleLive, setIsSaleLive] = useState(false);
  const [pickQuantity, setPickQuantity] = useState(1);
  const [activeMediaIndex, setActiveMediaIndex] = useState(0);
  const [claiming, setClaiming] = useState(false);
  const [interestedCount, setInterestedCount] = useState(0);
  const [isNotifyOpen, setIsNotifyOpen] = useState(false);
  const trackedItemViewRef = useRef<string | null>(null);

  const refetchClaims = useCallback(async () => {
    if (!sessionId) return;
    const { data, error } = await supabase.rpc("get_my_claims", { _session_id: sessionId });
    if (data) setClaims(data);
    if (error) console.error("Error fetching claims:", error);
  }, [sessionId]);

  const fetchCard = useCallback(async () => {
    if (!id) {
      setLoading(false);
      return;
    }
    const { data, error } = await supabase.from("cards").select("*").eq("id", id).maybeSingle();
    if (error) console.error("Error fetching listing:", error);
    setCard(data ?? null);
    if (data && trackedItemViewRef.current !== data.id) {
      trackedItemViewRef.current = data.id;
      trackEvent("item_view", {
        cardId: data.id,
        cardName: data.name,
        metadata: { status: data.status, preorder: Boolean(data.is_preorder) },
      });
    }
    if (data?.status === "coming_soon") {
      const { data: countData } = await supabase.rpc("get_coming_soon_interest_count", { _card_id: data.id });
      setInterestedCount(Number(countData ?? 0));
    } else {
      setInterestedCount(0);
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
    fetchCard();
    if (sessionId) refetchClaims();

    const fetchSaleSettings = async () => {
      const { data } = await supabase
        .from("app_settings")
        .select("sale_start_time")
        .eq("id", 1)
        .maybeSingle();
      if (data?.sale_start_time) {
        setIsSaleLive(new Date() >= new Date(data.sale_start_time));
      }
    };
    fetchSaleSettings();

    if (!id) return;
    const channel = supabase
      .channel(`product-detail-${id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cards", filter: `id=eq.${id}` },
        (payload) => {
          if (payload.eventType === "DELETE") setCard(null);
          else setCard(payload.new as Card);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, sessionId, fetchCard, refetchClaims]);

  const mediaUrls = useMemo(() => {
    if (!card) return [];
    const urls: string[] = [];
    if (card.photo_url) urls.push(card.photo_url);
    if (card.photo_urls) urls.push(...card.photo_urls);
    return urls.filter(Boolean);
  }, [card]);

  const comingSoon = isComingSoon(card);
  const maskPrice = shouldMaskPrice(card);
  const soldOut = card ? !comingSoon && card.quantity_available <= 0 : false;
  const categoryMeta = card ? CATEGORY_META[card.item_type as ItemType] : undefined;
  const myPendingClaims = useMemo(() => claims.filter((c) => c.status === "claimed"), [claims]);

  const handleShare = async () => {
    if (!card) return;
    trackEvent("share_click", { cardId: card.id, cardName: card.name, metadata: { source: "detail_page" } });
    const url = `${window.location.origin}/item/${card.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: card.name, text: `Check out ${card.name} on ${SELLER_NAME}`, url });
        return;
      }
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied!");
    } catch {
      toast.error("Couldn't copy link");
    }
  };

  const handleClaim = async () => {
    if (!card) return;
    if (isComingSoon(card)) {
      toast.info("This item is coming soon and not yet available to claim.");
      return;
    }
    if (!isSaleLive) {
      toast.info("The sale hasn't started yet! Stay tuned.");
      return;
    }
    if (!name || soldOut) return;
    const qty = Math.min(pickQuantity, card.quantity_available);
    trackEvent("claim_click", {
      cardId: card.id,
      cardName: card.name,
      metadata: { qty, preorder: Boolean(card.is_preorder), source: "detail_page" },
    });
    setClaiming(true);
    const { error } = await supabase.rpc("claim_units", {
      _card_id: card.id,
      _buyer_name: name,
      _session_id: sessionId,
      _quantity: qty,
      _buyer_phone: phone || null,
    });
    setClaiming(false);
    if (error) {
      toast.error(
        error.message?.includes("left in stock") || error.message?.includes("coming soon")
          ? error.message
          : "Too late! Someone beat you to it."
      );
    } else {
      toast.success(`Claimed ${pickQuantity} × ${card.name}!`, { description: "Open your cart to checkout." });
      setPickQuantity(1);
      await Promise.all([refetchClaims(), fetchCard()]);
    }
  };

  const handleUnclaim = async (claim: Claim, toastIdToDismiss?: string | number) => {
    const { error } = await supabase.rpc("release_claim", { _claim_id: claim.id, _session_id: sessionId });
    if (error) {
      toast.error("Couldn't unclaim");
    } else {
      toast("Released");
      if (toastIdToDismiss) toast.dismiss(toastIdToDismiss);
      await Promise.all([refetchClaims(), fetchCard()]);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!card) {
    return (
      <div className="min-h-screen container py-16 text-center space-y-4">
        <Package className="w-12 h-12 mx-auto text-muted-foreground opacity-50" />
        <h1 className="text-2xl font-bold">Listing not found</h1>
        <p className="text-muted-foreground">This item may have been removed or sold out.</p>
        <Button asChild>
          <Link to="/">Back to Store</Link>
        </Button>
      </div>
    );
  }

  const originalPrice = Number(card.price);
  const salePrice = card.sale_price !== null ? Number(card.sale_price) : null;
  const isOnSale = !comingSoon && salePrice !== null && salePrice < originalPrice;
  const displayPrice = isOnSale ? salePrice! : originalPrice;
  const isSlab = card.item_type === "slab";
  const maxPickable = Math.max(1, card.quantity_available);

  return (
    <div className="min-h-screen pb-28">
      <NameGate
        open={!name || !phone}
        initialName={name}
        onSubmit={(n, p) => {
          setIdentity(n, p);
          toast.success(`Welcome, ${n}! 👋`);
        }}
      />

      <header className="relative overflow-hidden border-b border-border">
        <div className="absolute inset-0 gradient-hero opacity-20" />
        <div className="relative container py-4 flex items-center gap-3">
          <Link
            to={categoryMeta ? `${categoryMeta.route}${comingSoon ? "?status=coming_soon" : ""}` : "/"}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/15 border border-primary/30 text-sm font-semibold text-primary hover:bg-primary/25 transition"
          >
            <ChevronLeft className="w-4 h-4" />
            {categoryMeta ? `Back to ${categoryMeta.label}` : "Back to Store"}
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <Button size="icon" variant="outline" onClick={handleShare} aria-label={`Share ${card.name}`}>
              <Share2 className="w-4 h-4" />
            </Button>
            <div className="hidden sm:flex items-center gap-2 md:hidden">
              <div className="w-8 h-8 rounded-lg gradient-gold flex items-center justify-center shadow-glow">
                <AppLogo className="w-full h-full" alt={`${SELLER_NAME} Logo`} />
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="container py-6">
        <div className="grid md:grid-cols-2 gap-6 lg:gap-10 max-w-5xl mx-auto">
          {/* Media */}
          <div className="space-y-3">
            <div className="aspect-[3/4] w-full rounded-2xl overflow-hidden border border-border bg-muted relative shadow-card-pop">
              {mediaUrls[activeMediaIndex] ? (
                <img
                  src={mediaUrls[activeMediaIndex]}
                  alt={card.name}
                  className={cn(
                    "w-full h-full",
                    card.item_type === "sealed_product" || card.item_type === "accessory" ? "object-contain bg-white p-3" : "object-cover"
                  )}
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground gap-2 p-6 text-center">
                  <Sparkles className="w-12 h-12 opacity-60" />
                  {comingSoon && <p className="text-xs font-semibold uppercase tracking-wider text-amber-400">Preview Photo Coming Soon</p>}
                </div>
              )}

              <div className="absolute top-3 left-3 flex flex-col items-start gap-1.5">
                {!comingSoon && card.is_preorder && (
                  <Badge className="px-2.5 py-1 text-xs bg-secondary text-secondary-foreground border-0 shadow-md">
                    <Truck className="w-3.5 h-3.5 mr-1 shrink-0" /> Pre-Order
                  </Badge>
                )}
                {isSlab && (card.grading_company || card.grade) && (
                  <Badge className="px-2.5 py-1 text-xs gradient-gold text-primary-foreground border-0 shadow-md font-bold">
                    <Award className="w-3.5 h-3.5 mr-1 shrink-0" />
                    {[card.grading_company, card.grade].filter(Boolean).join(" ")}
                  </Badge>
                )}
              </div>

              <div className="absolute top-3 right-3">
                {comingSoon ? (
                  <Badge className="px-2.5 py-1 text-xs bg-amber-500/95 text-slate-950 border-0 shadow-md font-bold">
                    {card.quantity_available} arriving
                  </Badge>
                ) : (
                  <Badge
                    className={cn(
                      "px-2.5 py-1 text-xs border-0 shadow-md",
                      soldOut ? "bg-destructive text-destructive-foreground" : "bg-success/90 text-success-foreground"
                    )}
                  >
                    {soldOut ? "Out of stock" : `${card.quantity_available} left`}
                  </Badge>
                )}
              </div>
            </div>

            {mediaUrls.length > 1 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {mediaUrls.map((url, idx) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => setActiveMediaIndex(idx)}
                    className={cn(
                      "w-16 h-20 rounded-lg overflow-hidden border-2 shrink-0 transition",
                      idx === activeMediaIndex ? "border-primary" : "border-border opacity-70 hover:opacity-100"
                    )}
                  >
                    <img src={url} alt={`${card.name} preview ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Info */}
          <div className="flex flex-col gap-5">
            <div className="space-y-2">
              {comingSoon && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-xs font-bold text-amber-300 tracking-wide">
                    <Clock className="w-3.5 h-3.5" />
                    {COMING_SOON_BADGE_LABEL}
                  </div>
                  {interestedCount > 0 && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-success/15 border border-success/40 text-xs font-bold text-success">
                      <Users className="w-3.5 h-3.5" />
                      {interestedCount} trainer{interestedCount === 1 ? "" : "s"} waiting
                    </div>
                  )}
                </div>
              )}
              <h1 className="text-2xl sm:text-3xl font-black leading-tight text-balance">{card.name}</h1>
              <p className="text-sm text-muted-foreground">
                {ITEM_TYPES.find((t) => t.value === card.item_type)?.label ?? card.item_type}
                {card.category ? ` • ${card.category}` : ""}
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-card p-4 space-y-1">
              {!comingSoon && (
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Price
                </p>
              )}
              <div className="flex items-baseline gap-2">
                {maskPrice ? (
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <span
                      className="font-display font-black text-3xl text-muted-foreground tracking-wider select-none"
                      aria-label="Price revealed at drop"
                    >
                      ₹••,•••
                    </span>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300">
                      Reveals at drop
                    </span>
                  </div>
                ) : (
                  <>
                    {isOnSale && (
                      <span className="text-base text-muted-foreground line-through tabular-nums">
                        {formatInr(originalPrice)}
                      </span>
                    )}
                    <span className="font-display font-black text-3xl text-primary tabular-nums">
                      {formatInr(displayPrice)}
                    </span>
                  </>
                )}
              </div>
              {comingSoon && (
                <p className="text-xs text-muted-foreground pt-1">
                  {maskPrice
                    ? "Pricing will be shared when stock goes live. Tap Notify Me below for an email alert."
                    : "Pre-order item. Tap Notify Me below for an email alert when it goes live."}
                </p>
              )}
              {!comingSoon && card.is_preorder && (
                <div className="mt-2 rounded-lg border border-secondary/30 bg-secondary/10 p-2.5 text-xs text-foreground space-y-1">
                  <p className="font-semibold text-secondary flex items-center gap-1.5">
                    <Truck className="w-3.5 h-3.5 shrink-0" />
                    Pre-Order · Ships in {PREORDER_SHIPPING_TEXT}
                  </p>
                  {NIGHT_UPC_PREORDER_IDS.has(card.id) && (
                    <p className="text-muted-foreground leading-relaxed">{NIGHT_UPC_PREORDER_NOTE}</p>
                  )}
                </div>
              )}
            </div>

            {/* Action area */}
            {comingSoon ? (
              <div className="space-y-2.5">
                <Button
                  size="lg"
                  disabled
                  aria-disabled="true"
                  className="w-full h-12 bg-muted text-muted-foreground border border-border font-bold cursor-not-allowed"
                >
                  <Clock className="w-4 h-4 mr-2 shrink-0" />
                  {COMING_SOON_BUTTON_LABEL}
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  type="button"
                  onClick={() => {
                    trackEvent("notify_open", { cardId: card.id, cardName: card.name, metadata: { source: "detail_page" } });
                    setIsNotifyOpen(true);
                  }}
                  className="w-full h-12 font-bold border-amber-500/50 text-amber-300 hover:bg-amber-500/15 hover:text-amber-200"
                >
                  <Mail className="w-5 h-5 mr-2 shrink-0" />
                  Notify Me
                </Button>
              </div>
            ) : !soldOut ? (
              <div className="flex items-center gap-3">
                <div className="flex items-center border border-border rounded-xl h-12 px-1 shrink-0 bg-card">
                  <button
                    className="w-9 h-9 flex items-center justify-center text-muted-foreground disabled:opacity-40"
                    onClick={() => setPickQuantity((q) => Math.max(1, q - 1))}
                    disabled={!isSaleLive || pickQuantity <= 1}
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-8 text-center font-bold tabular-nums">{Math.min(pickQuantity, maxPickable)}</span>
                  <button
                    className="w-9 h-9 flex items-center justify-center text-muted-foreground disabled:opacity-40"
                    onClick={() => setPickQuantity((q) => Math.min(maxPickable, q + 1))}
                    disabled={!isSaleLive || pickQuantity >= maxPickable}
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
                <Button
                  size="lg"
                  onClick={handleClaim}
                  disabled={claiming || !isSaleLive || !name}
                  className="flex-1 h-12 gradient-gold text-primary-foreground font-bold shadow-glow hover:opacity-90"
                >
                  {claiming ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
                  {isSaleLive ? (card.is_preorder ? "Pre-Order Now" : "Claim Now") : "Coming Soon"}
                </Button>
              </div>
            ) : (
              <Button size="lg" disabled className="w-full h-12 bg-destructive/20 text-destructive border border-destructive/40 font-bold">
                Out of Stock
              </Button>
            )}

            {/* Specifications */}
            <div className="rounded-2xl border border-border bg-card/60 p-4 space-y-2.5 text-sm">
              <h2 className="font-bold text-foreground">Item Details</h2>
              <dl className="grid grid-cols-2 gap-y-2 gap-x-4">
                {card.category && (
                  <>
                    <dt className="text-muted-foreground">Category</dt>
                    <dd className="font-medium text-right">{card.category}</dd>
                  </>
                )}
                {card.card_set && (
                  <>
                    <dt className="text-muted-foreground">Set</dt>
                    <dd className="font-medium text-right">{card.card_set}</dd>
                  </>
                )}
                {card.card_number && (
                  <>
                    <dt className="text-muted-foreground">Card #</dt>
                    <dd className="font-medium text-right">#{card.card_number}</dd>
                  </>
                )}
                {card.rarity && (
                  <>
                    <dt className="text-muted-foreground">Rarity</dt>
                    <dd className="font-medium text-right">{card.rarity}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Language</dt>
                <dd className="font-medium text-right">{card.language || "English"}</dd>
                {isSlab && card.grading_company && (
                  <>
                    <dt className="text-muted-foreground">Grading</dt>
                    <dd className="font-medium text-right">
                      {[card.grading_company, card.grade].filter(Boolean).join(" ")}
                    </dd>
                  </>
                )}
                {isSlab && card.cert_number && (
                  <>
                    <dt className="text-muted-foreground">Cert #</dt>
                    <dd className="font-medium text-right">{card.cert_number}</dd>
                  </>
                )}
                {!isSlab && card.condition && (
                  <>
                    <dt className="text-muted-foreground">Condition</dt>
                    <dd className="font-medium text-right">{card.condition}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">{comingSoon ? "Incoming Qty" : "Available Qty"}</dt>
                <dd className="font-medium text-right tabular-nums">{card.quantity_available}</dd>
                <dt className="text-muted-foreground">Status</dt>
                <dd className={cn("font-semibold text-right", comingSoon ? "text-amber-400" : soldOut ? "text-destructive" : card.is_preorder ? "text-secondary" : "text-success")}>
                  {comingSoon ? "Coming Soon" : soldOut ? "Out of Stock" : card.is_preorder ? "Pre-Order" : "In Stock"}
                </dd>
              </dl>
              {isSlab && card.slab_description && (
                <p className="pt-2 border-t border-border text-muted-foreground">{card.slab_description}</p>
              )}
            </div>
          </div>
        </div>
      </main>

      <CheckoutSheet
        myClaims={myPendingClaims}
        cards={card ? [card] : []}
        buyerName={name}
        onUnclaim={handleUnclaim}
        isSaleLive={isSaleLive}
        onFinalized={refetchClaims}
      />
      {comingSoon && (
        <NotifyMeDialog
          open={isNotifyOpen}
          onOpenChange={setIsNotifyOpen}
          cardId={card.id}
          cardName={card.name}
          cardImage={card.photo_url}
          source="detail_page"
          onSubscribed={() => {
            supabase.rpc("get_coming_soon_interest_count", { _card_id: card.id }).then(({ data }) => {
              if (data != null) setInterestedCount(Number(data));
            });
          }}
        />
      )}
    </div>
  );
};

export default ProductDetail;
