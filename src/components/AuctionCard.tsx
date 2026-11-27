import { useEffect, useRef, useState } from "react";
import { Database } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { toast } from "sonner";
import { Gavel, Loader2, Trophy, Clock, ImageOff, Zap, Share2, CheckCircle2, AlertTriangle } from "lucide-react";
import { CURRENCY } from "@/config";
import { cn } from "@/lib/utils";
import { effectiveAuctionStatus, nextMinBid, formatCountdown } from "@/lib/auction";

type AuctionItem = Database["public"]["Tables"]["auction_items"]["Row"];

interface Props {
  item: AuctionItem;
  sessionId: string;
  buyerName: string;
  buyerPhone: string;
  /** The linked card's current sale price -- undefined/null when this
   * auction isn't sourced from an existing card (no price to anchor to). */
  buyNowPrice?: number | null;
  /** Hero treatment for the top live auction: side-by-side on wider screens. */
  featured?: boolean;
}

// Bid chips are multiples of the item's own increment. Chip 1 is the minimum
// bid; each later chip raises it by another increment step.
const CHIP_STEPS = [1, 2, 5, 10];
// Last stretch of an auction: timer switches to the urgency colour.
const URGENT_MS = 5 * 60 * 1000;
const CRITICAL_MS = 60 * 1000;

export function AuctionCard({ item, sessionId, buyerName, buyerPhone, buyNowPrice, featured = false }: Props) {
  const [now, setNow] = useState(Date.now());
  const [customAmount, setCustomAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [buyingNow, setBuyingNow] = useState(false);
  const [chipStep, setChipStep] = useState(1);
  const [outbid, setOutbid] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const status = effectiveAuctionStatus(item, now);
  // Finished auctions collapse to a slim row: the result is all anyone wants.
  const compact = status === "ended" || status === "cancelled";
  const minBid = nextMinBid(item);
  const isMine = !!item.current_bid_session_id && item.current_bid_session_id === sessionId;
  const increment = Number(item.bid_increment);
  const chipAmount = minBid + (chipStep - 1) * increment;
  const msLeft = new Date(item.end_time).getTime() - now;
  const urgency = status === "live" ? (msLeft <= CRITICAL_MS ? "critical" : msLeft <= URGENT_MS ? "urgent" : "none") : "none";

  // Client-side outbid detection: we were the high bidder on the previous
  // render and someone else is now. Only works while the page is open (push
  // notifications cover the rest). Reset once we take the lead back.
  const wasMine = useRef(false);
  useEffect(() => {
    if (wasMine.current && !isMine && status === "live") {
      setOutbid(true);
      toast.warning(`You were outbid on ${item.title}`, {
        description: `${item.current_bid_name ?? "Someone"} is now at ${CURRENCY}${Number(item.current_bid).toFixed(0)}.`,
      });
    }
    if (isMine) setOutbid(false);
    wasMine.current = isMine;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMine, item.current_bid]);

  const submitBid = async (amount: number) => {
    if (!buyerName) return;
    if (amount < minBid) {
      toast.error(`Minimum bid is ${CURRENCY}${minBid.toFixed(0)}`);
      return;
    }
    setSubmitting(true);
    const { error } = await supabase.rpc("place_bid", {
      _auction_item_id: item.id,
      _session_id: sessionId,
      _buyer_name: buyerName,
      _buyer_phone: buyerPhone || null,
      _amount: amount,
    });
    setSubmitting(false);
    if (error) {
      toast.error(error.message || "Couldn't place bid");
    } else {
      toast.success(`Bid placed: ${CURRENCY}${amount.toFixed(0)}!`);
      setCustomAmount("");
      setChipStep(1);
    }
  };

  const canBuyNow =
    status === "live" &&
    buyNowPrice != null &&
    (item.current_bid == null || item.current_bid < buyNowPrice);

  const buyNow = async () => {
    if (!buyerName || buyNowPrice == null) return;
    if (!confirm(`Buy this now for ${CURRENCY}${buyNowPrice.toFixed(0)}? This ends the auction immediately -- you win it at this price, no more bidding.`)) return;
    setBuyingNow(true);
    const { error } = await supabase.rpc("buy_now_auction", {
      _auction_item_id: item.id,
      _session_id: sessionId,
      _buyer_name: buyerName,
      _buyer_phone: buyerPhone || null,
    });
    setBuyingNow(false);
    if (error) {
      toast.error(error.message || "Couldn't complete Buy Now");
    } else {
      toast.success(`You bought it for ${CURRENCY}${buyNowPrice.toFixed(0)}! 🎉`, {
        description: "We'll reach out on WhatsApp to arrange payment.",
      });
    }
  };

  const handleShare = async () => {
    const url = `${window.location.origin}/bidding?auction=${item.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: item.title, text: `Check out ${item.title}`, url });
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

  const statusBadge = {
    scheduled: <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-secondary text-secondary-foreground">UPCOMING</span>,
    live: <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-live text-live-foreground motion-safe:animate-pulse">● LIVE</span>,
    ended: <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">ENDED</span>,
    cancelled: <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-destructive/20 text-destructive">CANCELLED</span>,
  }[status];

  return (
    <Card
      id={`auction-${item.id}`}
      className={cn(
        "gradient-card-bg border-border overflow-hidden flex flex-col transition-shadow",
        compact && "flex-row opacity-90",
        featured && !compact && "sm:flex-row sm:col-span-2 lg:col-span-3 lg:min-h-[440px]",
        status === "live" && !isMine && !outbid && "border-primary/40",
        status === "live" && isMine && "border-success/60 shadow-claim",
        status === "live" && outbid && "border-warning/70",
      )}
    >
      <div
        className={cn(
          "relative bg-muted flex items-center justify-center overflow-hidden",
          compact ? "w-24 shrink-0 self-stretch min-h-[96px]" : "aspect-[4/3]",
          featured && !compact && "sm:w-1/2 sm:aspect-auto sm:min-h-[320px] lg:min-h-0 lg:[&>img]:absolute lg:[&>img]:inset-0 lg:[&>img]:h-full",
        )}
      >
        {item.video_url && !compact ? (
          // preload="none" + controls -- video only starts fetching once the
          // buyer taps play, instead of every card in the grid streaming its
          // clip automatically. That autoplay was eating into Supabase's
          // monthly egress quota for no reason on cards nobody was watching.
          <video
            src={item.video_url}
            poster={item.photo_url ?? undefined}
            className="w-full h-full object-cover"
            controls
            muted
            playsInline
            preload="none"
          />
        ) : item.photo_url && !imgFailed ? (
          // A broken photo URL used to render the alt text over the badge;
          // fall back to the placeholder icon instead.
          <img
            src={item.photo_url}
            alt=""
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <ImageOff className="w-8 h-8 text-muted-foreground" />
        )}
        {!compact && <div className="absolute top-2 left-2">{statusBadge}</div>}
        {!compact && <button
          type="button"
          onClick={handleShare}
          aria-label={`Share ${item.title}`}
          className="absolute top-2 right-2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
        >
          <Share2 className="h-4 w-4" />
        </button>}
        {status !== "ended" && status !== "cancelled" && (
          <div
            className={cn(
              "absolute bottom-2 right-2 flex items-center gap-1 px-2 py-1 rounded-full text-xs font-semibold tabular-nums",
              urgency === "none" && "bg-background/90",
              urgency === "urgent" && "bg-warning text-warning-foreground",
              urgency === "critical" && "bg-warning text-warning-foreground motion-safe:animate-pulse",
            )}
          >
            <Clock className="w-3 h-3" />
            {status === "scheduled" ? `Starts in ${formatCountdown(new Date(item.start_time).getTime() - now)}` : formatCountdown(new Date(item.end_time).getTime() - now)}
          </div>
        )}
      </div>

      <CardContent className={cn("p-3 flex-1 min-w-0 flex flex-col gap-2", compact && "justify-center gap-1.5", featured && !compact && "sm:p-5 sm:gap-3 sm:justify-center")}>
        <div>
          <p className={cn("font-bold", compact ? "line-clamp-2 text-sm" : "truncate", featured && !compact && "sm:text-xl")}>{item.title}</p>
          {item.description && !compact && <p className="text-xs text-muted-foreground line-clamp-2">{item.description}</p>}
        </div>

        <div className="rounded-lg border border-border bg-background/40 p-2.5 space-y-0.5">
          {status === "ended" ? (
            item.winner_name ? (
              <p className="text-sm leading-snug">
                {item.ended_via_buy_now ? (
                  <>
                    <Zap className="inline w-4 h-4 mr-1.5 -mt-0.5 align-middle text-success" />
                    <span className="font-semibold">{item.winner_name}</span> bought this directly for{" "}
                    <span className="font-bold">{CURRENCY}{Number(item.winner_amount).toFixed(0)}</span>
                  </>
                ) : (
                  <>
                    <Trophy className="inline w-4 h-4 mr-1.5 -mt-0.5 align-middle text-primary" />
                    <span className="font-semibold">{item.winner_name}</span> won for{" "}
                    <span className="font-bold">{CURRENCY}{Number(item.winner_amount).toFixed(0)}</span>
                  </>
                )}
              </p>
            ) : item.bid_count > 0 ? (
              // The stored row hasn't been finalized by sync_auction_statuses
              // yet (winner_name/winner_amount lag the clock), but there was
              // a bid -- show the current highest bidder as the winner
              // instead of falsely claiming no one bid.
              <p className="text-sm leading-snug">
                <Trophy className="inline w-4 h-4 mr-1.5 -mt-0.5 align-middle text-primary" />
                <span className="font-semibold">{item.current_bid_name}</span> won for{" "}
                <span className="font-bold">{CURRENCY}{Number(item.current_bid).toFixed(0)}</span>
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">No bids — unsold</p>
            )
          ) : (
            <>
              <p className="text-xs text-muted-foreground">{item.current_bid != null ? "Current bid" : "Starting bid"}</p>
              <p className={cn("font-black text-primary tabular-nums", featured ? "text-3xl" : "text-2xl")}>
                {CURRENCY}{Number(item.current_bid ?? item.starting_price).toFixed(0)}
              </p>
              {status === "live" && isMine && (
                <p className="flex items-center gap-1 text-xs font-bold text-success">
                  <CheckCircle2 className="w-3.5 h-3.5" /> You&apos;re the highest bidder
                </p>
              )}
              {status === "live" && outbid && !isMine && (
                <p className="flex items-center gap-1 text-xs font-bold text-warning">
                  <AlertTriangle className="w-3.5 h-3.5" /> You&apos;ve been outbid by {item.current_bid_name}
                </p>
              )}
              {item.current_bid_name && !isMine && !outbid && (
                <p className="text-xs font-semibold text-foreground">{item.current_bid_name} is winning</p>
              )}
              <p className="text-[11px] text-muted-foreground">{item.bid_count} bid{item.bid_count === 1 ? "" : "s"}</p>
            </>
          )}
        </div>

        {status === "live" && (
          <div className="space-y-1.5 mt-auto pt-1">
            {canBuyNow && (
              <Button
                className="w-full h-11 bg-success hover:bg-success/90 text-success-foreground font-bold"
                disabled={buyingNow || !buyerName}
                onClick={buyNow}
              >
                {buyingNow ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 mr-1.5" />}
                Buy Now {CURRENCY}{buyNowPrice!.toFixed(0)}
              </Button>
            )}
            <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Bid amount">
              {CHIP_STEPS.map((step) => (
                <button
                  key={step}
                  type="button"
                  role="radio"
                  aria-checked={chipStep === step}
                  disabled={submitting || !buyerName || isMine}
                  onClick={() => setChipStep(step)}
                  className={cn(
                    "min-h-[40px] rounded-lg border text-xs font-bold tabular-nums transition-colors disabled:opacity-50",
                    chipStep === step
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-muted/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {step === 1 ? "Min" : `+${CURRENCY}${(step - 1) * increment}`}
                </button>
              ))}
            </div>
            <Button
              className={cn("w-full font-bold h-11", isMine ? "bg-success/20 text-success hover:bg-success/20" : "gradient-primary text-primary-foreground")}
              disabled={submitting || !buyerName || isMine}
              onClick={() => submitBid(chipAmount)}
            >
              {submitting ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : isMine ? <CheckCircle2 className="w-4 h-4 mr-1.5" /> : <Gavel className="w-4 h-4 mr-1.5" />}
              {isMine ? "You're winning" : `Place bid ${CURRENCY}${chipAmount.toFixed(0)}`}
            </Button>
            <div className="flex gap-1.5">
              <Input
                type="number"
                inputMode="decimal"
                placeholder={`Custom (min ${CURRENCY}${minBid.toFixed(0)})`}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
                className="h-9 text-sm"
                min={minBid}
                disabled={submitting || !buyerName}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={submitting || !buyerName || !customAmount}
                onClick={() => submitBid(Number(customAmount))}
              >
                Bid
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
