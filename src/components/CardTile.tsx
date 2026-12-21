import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CLAIM_DURATION_MINUTES, ITEM_TYPES, PREORDER_MIN_DAYS, PREORDER_MAX_DAYS, COMING_SOON_BADGE_LABEL, COMING_SOON_BUTTON_LABEL } from "@/config";
import type { Database } from "@/integrations/supabase/types";
import { Sparkles, Check, Minus, Plus, Truck, History, Images, Play, Award, Share2, Clock, Mail, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { isComingSoon, shouldMaskPrice, formatInr } from "@/lib/inventory";
import { NotifyMeDialog } from "./NotifyMeDialog";
import ClaimCountdown from "./ClaimCountdown";
import { addDays, addMinutes, format, isPast } from "date-fns";
import React, { useState, useMemo, useRef, useEffect } from "react";
import { Link } from "react-router-dom";
import MediaCarouselDialog from "./MediaCarouselDialog";
import { toast } from "sonner";

type Card = Database["public"]["Tables"]["cards"]["Row"];
type Claim = Database["public"]["Tables"]["claims"]["Row"];

interface Props {
  card: Card;
  myClaims: Claim[];
  interestedCount?: number;
  onClaim: (card: Card, quantity: number) => void;
  onUnclaim: (claim: Claim, toastId?: string | number) => void;
  disabled?: boolean;
  isSaleLive: boolean;
}

function CardTileImpl({ card, myClaims, interestedCount = 0, onClaim, onUnclaim, disabled, isSaleLive }: Props) {
  const [pickQuantity, setPickQuantity] = useState(1);
  const [isCarouselOpen, setIsCarouselOpen] = useState(false);
  const [isNotifyOpen, setIsNotifyOpen] = useState(false);
  const [localSubscribedBump, setLocalSubscribedBump] = useState(0);
  const [initialMediaIndex, setInitialMediaIndex] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);
  const [isInView, setIsInView] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);

  // Thumbnail videos never autoplay -- that was streaming full video for every
  // listing a buyer merely scrolled past, which is what blew out Supabase's
  // egress quota. Playback now only starts on an explicit tap, and pausing on
  // scroll-out (instead of resuming) means a forgotten video can't keep
  // streaming in the background either.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting && !video.paused) {
          video.pause();
          setIsVideoPlaying(false);
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(video);
    return () => observer.disconnect();
  }, [card.video_url]);

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const url = `${window.location.origin}${window.location.pathname}?card=${card.id}`;
    const title = card.name;
    try {
      if (navigator.share) {
        await navigator.share({ title, text: `Check out ${title}`, url });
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

  const handlePlayClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    video.play().catch(() => {});
    setIsVideoPlaying(true);
  };

  // Same idea for the photo slideshow and the tier-ring/claim-button glow
  // animations -- only run them while the card is actually visible, so an
  // entire grid of listings isn't ticking timers/animating off-screen. A
  // tight threshold here would flip isInView (and so restart those CSS
  // animations) right at the exact moment a card crosses the viewport edge
  // -- i.e. constantly, while actively scrolling -- which reads as the grid
  // blinking. The generous rootMargin keeps that boundary well outside the
  // visible area so toggling doesn't happen while a card is on screen.
  useEffect(() => {
    const el = imageContainerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setIsInView(entry.isIntersecting), {
      threshold: 0,
      rootMargin: "200px 0px",
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const myTotalClaimed = myClaims.reduce((sum, c) => sum + c.quantity, 0);
  const comingSoon = isComingSoon(card);
  const maskPrice = shouldMaskPrice(card);
  const soldOut = !comingSoon && card.quantity_available <= 0;
  const isClaimButtonDisabled = disabled || comingSoon || !isSaleLive || soldOut;

  const allMediaUrls = useMemo(() => {
    const urls: string[] = [];
    if (card.video_url) urls.push(card.video_url);
    if (card.photo_url) urls.push(card.photo_url);
    if (card.photo_urls) urls.push(...card.photo_urls);
    return urls.filter(Boolean);
  }, [card.video_url, card.photo_url, card.photo_urls]);

  // Photos only (no video) -- what the thumbnail auto-cycles through when
  // there's more than one and no video is taking over the display.
  const photoOnlyUrls = useMemo(() => {
    const urls: string[] = [];
    if (card.photo_url) urls.push(card.photo_url);
    if (card.photo_urls) urls.push(...card.photo_urls);
    return urls.filter(Boolean);
  }, [card.photo_url, card.photo_urls]);

  const hasSlideshow = !card.video_url && photoOnlyUrls.length > 1;

  useEffect(() => {
    if (!hasSlideshow || !isInView) return;
    const interval = setInterval(() => {
      setSlideIndex((i) => (i + 1) % photoOnlyUrls.length);
    }, 2000);
    return () => clearInterval(interval);
  }, [hasSlideshow, isInView, photoOnlyUrls.length]);

  const handleMediaClick = (clickedUrl: string) => {
    const index = allMediaUrls.indexOf(clickedUrl);
    if (index !== -1) {
      setInitialMediaIndex(index);
      setIsCarouselOpen(true);
    }
  };

  const currentDisplayMediaUrl = card.video_url || (hasSlideshow ? photoOnlyUrls[slideIndex] : card.photo_url);

  const originalPrice = Number(card.price);
  const salePrice = card.sale_price !== null ? Number(card.sale_price) : null;
  const isOnSale = salePrice !== null && salePrice < originalPrice;
  const displayPrice = isOnSale ? salePrice : originalPrice;

  const discountPercentage = useMemo(() => {
    if (isOnSale && originalPrice > 0) {
      return Math.round(((originalPrice - salePrice!) / originalPrice) * 100);
    }
    return 0;
  }, [originalPrice, salePrice, isOnSale]);

  const maxPickable = Math.max(1, card.quantity_available);

  const arrivalWindow = useMemo(() => {
    if (!card.is_preorder) return null;
    const published = new Date(card.created_at);
    const start = addDays(published, PREORDER_MIN_DAYS);
    const end = addDays(published, PREORDER_MAX_DAYS);
    return `${format(start, "MMM d")} – ${format(end, "MMM d")}`;
  }, [card.is_preorder, card.created_at]);

  const handleClaimClick = () => {
    if (comingSoon) return;
    const qty = Math.min(pickQuantity, card.quantity_available);
    if (qty <= 0) return;
    onClaim(card, qty);
    setPickQuantity(1);
  };

  const isSlab = card.item_type === "slab";

  // Any listing (not just slabs) can get the animated ring -- the admin sets
  // this per listing (see VISUAL_TIERS), it isn't derived automatically.
  // Suppressed once sold out -- a shimmering "buy me" effect on something
  // nobody can actually buy right now just reads as broken/misleading.
  const tierRingClass =
    soldOut
      ? null
      : card.visual_tier === "top_grade"
      ? "slab-ring-gold"
      : card.visual_tier === "low_pop"
      ? "slab-ring-holo"
      : null;

  // gradient-pan/pulse-glow animate paint properties (background-position,
  // box-shadow), not compositor ones -- with many cards in the grid, running
  // them off-screen is pure repaint cost that shows up as scroll jank on
  // iOS. Only animate while the card is actually visible (isInView, above).
  const Ring = ({ children }: { children: React.ReactNode }) =>
    tierRingClass ? (
      <div className={cn("h-full rounded-2xl p-[3px]", tierRingClass, isInView && "animate-gradient-pan")}>{children}</div>
    ) : (
      <>{children}</>
    );

  return (
    <>
      <Ring>
      <div
        id={`card-${card.id}`}
        className={cn(
          "group relative flex flex-col h-full overflow-hidden rounded-2xl gradient-card-bg border border-border shadow-card-pop animate-fade-in transition-all",
          soldOut && myTotalClaimed === 0 && "opacity-60 grayscale",
          myTotalClaimed > 0 && "ring-2 ring-success shadow-claim"
        )}
      >
        {comingSoon && (
          <div className="w-full bg-amber-500 text-slate-950 px-2 py-1 text-[10px] font-extrabold tracking-wider uppercase flex items-center justify-center gap-1.5 shrink-0">
            <Clock className="w-3 h-3 shrink-0" />
            <span>{COMING_SOON_BADGE_LABEL}</span>
          </div>
        )}
        <div
          ref={imageContainerRef}
          className="aspect-[3/4] w-full overflow-hidden bg-muted relative cursor-pointer"
          onClick={() => currentDisplayMediaUrl && handleMediaClick(currentDisplayMediaUrl)}
        >
          {currentDisplayMediaUrl ? (
            card.video_url ? (
              <div className="relative w-full h-full">
                <video
                  ref={videoRef}
                  src={card.video_url}
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  loop
                  muted
                  playsInline
                  preload="none"
                  poster={card.photo_url ?? undefined}
                  onPause={() => setIsVideoPlaying(false)}
                />
                {!isVideoPlaying && (
                  <button
                    type="button"
                    onClick={handlePlayClick}
                    aria-label="Play video preview"
                    className="absolute inset-0 flex items-center justify-center bg-black/20"
                  >
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white">
                      <Play className="h-6 w-6 fill-white" />
                    </span>
                  </button>
                )}
              </div>
            ) : hasSlideshow ? (
              photoOnlyUrls.map((url, i) => (
                <img
                  key={url}
                  src={url}
                  alt={card.name}
                  loading="lazy"
                  className={cn(
                    "absolute inset-0 w-full h-full transition-[opacity,transform] duration-700 ease-in-out group-hover:scale-105",
                    card.item_type === "sealed_product" || card.item_type === "accessory" ? "object-contain bg-white p-2" : "object-cover",
                    i === slideIndex ? "opacity-100" : "opacity-0"
                  )}
                />
              ))
            ) : (
              <img
                src={currentDisplayMediaUrl}
                alt={card.name}
                loading="lazy"
                className={cn(
                  "w-full h-full transition-transform duration-500 group-hover:scale-105",
                  card.item_type === "sealed_product" || card.item_type === "accessory" ? "object-contain bg-white p-2" : "object-cover"
                )}
              />
            )
          ) : (
            <div className="w-full h-full flex items-center justify-center text-muted-foreground">
              <Sparkles className="w-10 h-10" />
            </div>
          )}
          <button
            type="button"
            onClick={handleShare}
            aria-label={`Share ${card.name}`}
            className="absolute bottom-2 right-2 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <Share2 className="h-4 w-4" />
          </button>
          {hasSlideshow && (
            <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-1">
              {photoOnlyUrls.map((_, i) => (
                <span
                  key={i}
                  className={cn(
                    "w-1.5 h-1.5 rounded-full transition-colors",
                    i === slideIndex ? "bg-white" : "bg-white/40"
                  )}
                />
              ))}
            </div>
          )}
          <div className="absolute top-2 right-2 max-w-[calc(42%-6px)] flex flex-col items-end gap-1">
            {!comingSoon && isOnSale && (
              <Badge className="max-w-full px-2 text-[11px] bg-accent text-accent-foreground border-0 shadow-md">
                <span className="truncate">-{discountPercentage}%</span>
              </Badge>
            )}
            {comingSoon ? (
              <Badge className="max-w-full px-2 text-[11px] border-0 shadow-md bg-amber-500/95 text-slate-950 font-bold">
                <span className="truncate">{card.quantity_available} arriving</span>
              </Badge>
            ) : (
              <Badge className={cn("max-w-full px-2 text-[11px] border-0 shadow-md", soldOut ? "bg-destructive text-destructive-foreground" : "bg-success/90 text-success-foreground")}>
                <span className="truncate">{soldOut ? "Out of stock" : `${card.quantity_available} left`}</span>
              </Badge>
            )}
          </div>
          {(myTotalClaimed > 0 || card.is_vintage || isSlab || (!comingSoon && card.is_preorder) || (card.condition && !isSlab) || (card.language && card.language !== "English")) && (
            <div className="absolute top-2 left-2 max-w-[calc(58%-6px)] flex flex-col items-start gap-1">
              {!comingSoon && card.is_preorder && (
                <Badge className="max-w-full px-2 text-[11px] bg-secondary text-secondary-foreground border-0 shadow-md">
                  <Truck className="w-3 h-3 mr-1 shrink-0" /> <span className="truncate">Pre-Order</span>
                </Badge>
              )}
              {isSlab && (card.grading_company || card.grade) && (
                <Badge
                  className={cn(
                    "max-w-full px-2 text-[11px] border-0 shadow-md font-bold",
                    tierRingClass === "slab-ring-gold" && cn("gradient-gold text-primary-foreground", isInView && "animate-pulse-glow"),
                    tierRingClass === "slab-ring-holo" && cn("slab-ring-holo text-white", isInView && "animate-gradient-pan"),
                    !tierRingClass && "bg-card text-foreground border border-border"
                  )}
                >
                  <Award className="w-3 h-3 mr-1 shrink-0" />
                  <span className="truncate">{[card.grading_company, card.grade].filter(Boolean).join(" ")}</span>
                </Badge>
              )}
              {isSlab && card.population_count != null && (
                <Badge className="max-w-full px-2 text-[11px] bg-card text-foreground border border-border shadow-md">
                  <span className="truncate">Pop {card.population_count}{card.population_note ? ` · ${card.population_note}` : ""}</span>
                </Badge>
              )}
              {card.is_vintage && (
                <Badge className="max-w-full px-2 text-[11px] border-0 shadow-md font-bold bg-amber-900 text-amber-100">
                  <History className="w-3 h-3 mr-1 shrink-0" /> <span className="truncate">Vintage</span>
                </Badge>
              )}
              {card.condition && !isSlab && (
                <Badge className="max-w-full px-2 text-[11px] min-w-0 bg-card text-foreground border border-border shadow-md">
                  <span className="truncate">{card.condition}</span>
                </Badge>
              )}
              {card.language && card.language !== "English" && (
                <Badge className="max-w-full px-2 text-[11px] bg-card text-foreground border border-border shadow-md">
                  <span className="truncate">{card.language}</span>
                </Badge>
              )}
              {myTotalClaimed > 0 && (
                <div className="max-w-full bg-success text-success-foreground px-2 py-1 rounded-full text-xs font-bold flex items-center gap-1 animate-claim-pop shadow-claim">
                  <Check className="w-3 h-3 shrink-0" /> <span className="truncate">{myTotalClaimed} yours</span>
                </div>
              )}
            </div>
          )}
          {allMediaUrls.length > 1 && (
            <div className="absolute bottom-2 left-2 z-10">
              <div className="shrink-0 bg-black/60 text-white px-1.5 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1">
                <Images className="w-3 h-3" /> {allMediaUrls.length}
              </div>
            </div>
          )}
        </div>

        <div className="p-3 flex flex-col flex-1 gap-2">
          <div className="space-y-0.5">
            <Link to={`/item/${card.id}`} className="block group/title">
              <h3 className="font-bold leading-tight group-hover/title:text-primary transition-colors">{card.name}</h3>
            </Link>
            {card.item_type !== "card" && !isSlab && (
              <p className="text-xs font-semibold text-secondary line-clamp-2 break-words">
                {ITEM_TYPES.find((t) => t.value === card.item_type)?.label ?? card.item_type}
              </p>
            )}
            {(card.card_set || card.card_number || card.rarity || card.category) && (
              <p className="text-xs text-muted-foreground line-clamp-2">
                {[card.card_set, card.card_number && `#${card.card_number}`, card.rarity, card.category].filter(Boolean).join(" • ")}
              </p>
            )}
            {arrivalWindow && !comingSoon && (
              <p className="text-xs font-semibold text-secondary flex items-center gap-1 mt-0.5">
                <Truck className="w-3 h-3" /> Arrives {arrivalWindow}
              </p>
            )}
            {isSlab && card.slab_description && (
              <p className="text-xs text-muted-foreground line-clamp-3 mt-1">{card.slab_description}</p>
            )}
          </div>
          <div className="mt-auto space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-col">
              {comingSoon && (
                <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-400">
                  {maskPrice ? "Drop Price" : "Est. Drop Price"}
                </span>
              )}
              <div className="flex items-baseline gap-1">
                {maskPrice ? (
                  <span
                    className="font-display font-bold text-lg text-muted-foreground tracking-wider select-none"
                    aria-label="Price revealed at drop"
                  >
                    ₹••,•••
                  </span>
                ) : (
                  <>
                    {!comingSoon && isOnSale && (
                      <span className="text-xs text-muted-foreground line-through">
                        {formatInr(originalPrice)}
                      </span>
                    )}
                    <span className="font-display font-bold text-lg text-primary tabular-nums">
                      {formatInr(comingSoon ? originalPrice : displayPrice)}
                    </span>
                  </>
                )}
              </div>
            </div>
            {comingSoon && (interestedCount + localSubscribedBump) > 0 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success/15 border border-success/30 text-[10px] font-bold text-success shrink-0">
                <Users className="w-3 h-3" /> {interestedCount + localSubscribedBump} waiting
              </span>
            )}
          </div>

          {comingSoon ? (
            <div className="flex flex-col gap-1.5">
              <Button
                size="sm"
                disabled
                aria-disabled="true"
                className="w-full px-2 h-auto min-h-8 py-1.5 text-[11px] sm:text-xs font-bold bg-muted text-muted-foreground border border-border cursor-not-allowed whitespace-normal leading-tight"
              >
                {COMING_SOON_BUTTON_LABEL}
              </Button>
              <Button
                size="sm"
                variant="outline"
                type="button"
                onClick={() => setIsNotifyOpen(true)}
                className="w-full h-8 px-2 text-xs font-semibold border-amber-500/40 text-amber-300 hover:bg-amber-500/15 hover:text-amber-200"
              >
                <Mail className="w-3.5 h-3.5 mr-1 shrink-0" />
                <span className="truncate">Notify Me by Email</span>
              </Button>
            </div>
          ) : !soldOut && (
            // Stacked below sm: at 2-column mobile width, a shrink-0 stepper
            // next to the button leaves too little room for "Coming Soon" to
            // render without truncating (worse once a shimmer ring's padding
            // eats a few more px) -- full-width button on its own row sidesteps
            // that instead of fine-tuning pixels.
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
              <div className="flex items-center justify-center border border-border rounded-lg shrink-0">
                <button
                  className="w-6 h-7 flex items-center justify-center text-muted-foreground disabled:opacity-40"
                  onClick={() => setPickQuantity((q) => Math.max(1, q - 1))}
                  disabled={isClaimButtonDisabled || pickQuantity <= 1}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-5 text-center text-sm font-semibold">{Math.min(pickQuantity, maxPickable)}</span>
                <button
                  className="w-6 h-7 flex items-center justify-center text-muted-foreground disabled:opacity-40"
                  onClick={() => setPickQuantity((q) => Math.min(maxPickable, q + 1))}
                  disabled={isClaimButtonDisabled || pickQuantity >= maxPickable}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <Button
                size="sm"
                onClick={handleClaimClick}
                disabled={isClaimButtonDisabled}
                className={cn(
                  "sm:flex-1 min-w-0 px-1.5 text-xs sm:text-sm text-primary-foreground font-bold",
                  isClaimButtonDisabled
                    ? "bg-muted-foreground/50 cursor-not-allowed"
                    : cn("gradient-gold hover:opacity-90 shadow-glow", isInView && "animate-pulse-glow")
                )}
              >
                <span className="truncate">{isSaleLive ? (card.is_preorder ? "Order" : "Claim") : "Coming Soon"}</span>
              </Button>
            </div>
          )}

          {myClaims.length > 0 && (
            <div className="space-y-1 pt-1 border-t border-border/60">
              {myClaims.map((claim) => (
                <div key={claim.id} className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">{claim.quantity} unit{claim.quantity === 1 ? "" : "s"}</p>
                    {claim.status === "claimed" && (
                      <ClaimCountdown
                        claimedAt={claim.claimed_at}
                        onExpired={() => {
                          const toastId = toast.warning("Claim expired", { description: `${card.name} was released.` });
                          onUnclaim(claim, toastId);
                        }}
                        className="text-[10px] px-1.5 py-0.5"
                      />
                    )}
                    {claim.status === "checked_out" && (
                      <span className="text-[10px] text-success font-semibold">✓ Checked out</span>
                    )}
                  </div>
                  {claim.status === "claimed" && (
                    <Button size="sm" variant="outline" onClick={() => onUnclaim(claim)}>
                      Unclaim
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
          </div>
        </div>
      </div>
      </Ring>
      {allMediaUrls.length > 0 && (
        <MediaCarouselDialog
          open={isCarouselOpen}
          onOpenChange={setIsCarouselOpen}
          mediaUrls={allMediaUrls}
          initialIndex={initialMediaIndex}
        />
      )}
      {comingSoon && (
        <NotifyMeDialog
          open={isNotifyOpen}
          onOpenChange={setIsNotifyOpen}
          cardId={card.id}
          cardName={card.name}
          cardImage={card.photo_url}
          source="card_tile"
          onSubscribed={(already) => {
            if (!already) setLocalSubscribedBump((n) => n + 1);
          }}
        />
      )}
    </>
  );
}

// Memoised: a claim on one listing must not re-render every other tile.
export const CardTile = React.memo(CardTileImpl);
