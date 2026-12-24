import { useIsMobile } from "@/hooks/use-mobile";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetDescription, SheetFooter } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ShoppingBag, MessageCircle, X, AlertTriangle, Truck, Loader2, MapPin, Plus } from "lucide-react";
import { Database } from "@/integrations/supabase/types";
import { CURRENCY, SELLER_NAME, SELLER_WHATSAPP, CLAIM_DURATION_MINUTES, PREORDER_SHIPPING_TEXT } from "@/config";
import { addMinutes, isPast } from "date-fns";
import { useEffect, useMemo, useState } from "react";
import ClaimCountdown from "./ClaimCountdown";
import { supabase } from "@/integrations/supabase/client";
import { useBuyer } from "@/hooks/useBuyer";
import { isComingSoon } from "@/lib/inventory";
import { estimateCartShipping, fetchDelhiveryQuote, type DelhiveryQuote } from "@/lib/shipping";
import { trackEvent } from "@/lib/analytics";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { AddressManagerDialog, type BuyerAddress } from "./AddressManagerDialog";

const PIN_STORAGE_KEY = "yanks_tcg_buyer_pincode";

type Card = Database["public"]["Tables"]["cards"]["Row"];
type Claim = Database["public"]["Tables"]["claims"]["Row"];

interface Props {
  myClaims: Claim[];
  cards: Card[];
  buyerName: string;
  onUnclaim: (claim: Claim, toastId?: string | number) => void;
  isSaleLive?: boolean;
  onFinalized?: () => void;
}

export function CheckoutSheet({ myClaims, cards, buyerName, onUnclaim, isSaleLive = true, onFinalized }: Props) {
  const isMobile = useIsMobile();
  const { sessionId, phone: buyerPhone } = useBuyer();

  const cardById = useMemo(() => {
    const map: Record<string, Card> = {};
    for (const c of cards) map[c.id] = c;
    return map;
  }, [cards]);

  // Defensive guard: coming_soon items can never be checked out even if
  // stale/tampered client state somehow included a claim referencing one.
  const activeClaims = useMemo(
    () => myClaims.filter((claim) => !isComingSoon(cardById[claim.card_id])),
    [myClaims, cardById]
  );

  const [pincode, setPincode] = useState<string>(() => {
    try {
      return localStorage.getItem(PIN_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  });
  const [addresses, setAddresses] = useState<BuyerAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [addressDialogOpen, setAddressDialogOpen] = useState(false);
  const [quote, setQuote] = useState<DelhiveryQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const selectedAddress = useMemo(
    () => addresses.find((a) => a.id === selectedAddressId) ?? null,
    [addresses, selectedAddressId]
  );

  useEffect(() => {
    if (!sessionId) return;
    let active = true;
    (supabase as any)
      .rpc("list_buyer_addresses", { _session_id: sessionId })
      .then(({ data }: { data: BuyerAddress[] | null }) => {
        if (!active || !data) return;
        setAddresses(data);
        if (data.length > 0) {
          const def = data.find((a) => a.is_default) ?? data[0];
          setSelectedAddressId((prev) => prev ?? def.id);
          setPincode((prev) => (/^[1-9][0-9]{5}$/.test(prev) ? prev : def.pincode));
        }
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  const handleSelectAddress = (addr: BuyerAddress) => {
    setSelectedAddressId(addr.id);
    setPincode(addr.pincode);
  };

  const isValidPin = /^[1-9][0-9]{5}$/.test(pincode);

  const totalUnits = activeClaims.reduce((s, c) => s + c.quantity, 0);
  const subtotal = activeClaims.reduce((s, c) => s + c.quantity * Number(c.unit_price), 0);
  const estimate = useMemo(() => estimateCartShipping(activeClaims, cardById), [activeClaims, cardById]);

  useEffect(() => {
    try {
      if (pincode) localStorage.setItem(PIN_STORAGE_KEY, pincode);
      else localStorage.removeItem(PIN_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, [pincode]);

  useEffect(() => {
    if (activeClaims.length === 0 || !isValidPin) {
      setQuote(null);
      setQuoteError(null);
      setQuoteLoading(false);
      return;
    }

    let cancelled = false;
    setQuoteLoading(true);
    setQuoteError(null);

    const timer = window.setTimeout(async () => {
      const { data, error } = await fetchDelhiveryQuote(pincode, estimate.weightGrams, "S");
      if (cancelled) return;
      setQuoteLoading(false);
      if (error || !data) {
        setQuote(null);
        setQuoteError(error || "Shipping unavailable for this pincode.");
      } else {
        setQuote(data);
        setQuoteError(null);
        trackEvent("pincode_quote", {
          metadata: {
            pincode,
            shipping_fee: data.shipping_fee + estimate.packingFee,
            weight_grams: estimate.weightGrams,
          },
        });
      }
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeClaims.length, estimate.weightGrams, isValidPin, pincode]);

  const shippingFee = quote !== null ? quote.shipping_fee + estimate.packingFee : null;
  const grandTotal = shippingFee !== null ? subtotal + shippingFee : subtotal;

  const hasPreorderItems = activeClaims.some((claim) => cardById[claim.card_id]?.is_preorder);

  const shippingSummaryLine =
    shippingFee !== null
      ? `Shipping (Delhivery${pincode ? ` to ${pincode}` : ""}): ${CURRENCY}${shippingFee}`
      : isValidPin
      ? `Shipping (Delhivery to ${pincode}): To be confirmed`
      : "Shipping: To be confirmed (enter pincode)";

  const addressWaBlock = selectedAddress
    ? `\n\nDeliver to (${selectedAddress.label}):\n${selectedAddress.recipient_name} · ${selectedAddress.phone}\n${selectedAddress.address_line1}${selectedAddress.address_line2 ? `, ${selectedAddress.address_line2}` : ""}\n${selectedAddress.city}, ${selectedAddress.state} – ${selectedAddress.pincode}`
    : "";

  const message = `Hi ${SELLER_NAME}! I'm ${buyerName}.\n\nI've claimed ${totalUnits} item${totalUnits === 1 ? "" : "s"}:\n${activeClaims
    .map((claim, i) => {
      const card = cardById[claim.card_id];
      if (!card) return `${i + 1}. (listing unavailable) x${claim.quantity}`;
      const imageUrl = card.photo_url;
      const lineTotal = claim.quantity * Number(claim.unit_price);
      const preorderNote = card.is_preorder ? `\n   🚚 Pre-order — ships in ${PREORDER_SHIPPING_TEXT}` : '';
      return `${i + 1}. ${card.name}${card.card_set ? ` (${card.card_set})` : ""} x${claim.quantity} — ${CURRENCY}${lineTotal.toFixed(0)}${card.condition ? ` (${card.condition})` : ''}${preorderNote}${imageUrl ? `\n${imageUrl}` : ''}`;
    })
    .join("\n")}\n\nSubtotal: ${CURRENCY}${subtotal.toFixed(0)}\n${shippingSummaryLine}\nTotal: ${CURRENCY}${grandTotal.toFixed(0)}${shippingFee === null ? " + shipping" : ""}${addressWaBlock}\n\nPlease share payment details. 🙏`;

  const waLink = `https://wa.me/${SELLER_WHATSAPP}?text=${encodeURIComponent(message)}`;

  const hasExpiredClaims = useMemo(() => {
    return activeClaims.some((claim) => {
      const claimedDate = new Date(claim.claimed_at);
      const expiryDate = addMinutes(claimedDate, CLAIM_DURATION_MINUTES);
      return isPast(expiryDate);
    });
  }, [activeClaims]);

  const canFinalize = !hasExpiredClaims && isValidPin && !quoteLoading;

  const handleFinalize = async (e?: React.MouseEvent) => {
    if (activeClaims.length === 0) {
      e?.preventDefault();
      toast.error("No purchasable items in your cart.");
      return;
    }
    if (!isValidPin) {
      e?.preventDefault();
      toast.error("Please enter a valid 6-digit pincode to calculate shipping.");
      document.getElementById("buyer-pincode")?.focus();
      return;
    }
    if (hasExpiredClaims) {
      e?.preventDefault();
      toast.error("Some claims have expired. Please unclaim them.");
      return;
    }
    if (quoteLoading) {
      e?.preventDefault();
      return;
    }
    trackEvent("checkout_click", {
      metadata: {
        items: totalUnits,
        subtotal,
        shipping_fee: shippingFee,
        total: grandTotal,
        pincode,
      },
    });
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.([15, 30, 15]);
    }
    await supabase.rpc("finalize_claims", { _session_id: sessionId });
    if (selectedAddress) {
      await (supabase as any).rpc("save_order_shipping", {
        _session_id: sessionId,
        _address_id: selectedAddress.id,
        _box_label: estimate.boxLabel,
        _weight_grams: estimate.weightGrams,
        _shipping_fee: shippingFee,
      });
    }
    onFinalized?.();
  };

  if (!isSaleLive) return null;

  return (
    <>
    <Sheet onOpenChange={(open) => {
      if (open) trackEvent("cart_open", { metadata: { items: totalUnits, subtotal } });
    }}>
      <SheetTrigger asChild>
        <button
          disabled={activeClaims.length === 0}
          className="fixed inset-x-0 z-40 bottom-[calc(var(--nav-height)+env(safe-area-inset-bottom))] border-t border-primary/30 bg-card shadow-[0_-8px_24px_-12px_rgba(0,0,0,0.6)] active:scale-[0.99] transition-transform disabled:hidden md:inset-x-auto md:right-6 md:bottom-6 md:w-[400px] md:rounded-2xl md:border md:border-primary/40 md:shadow-2xl"
          aria-label="Open cart"
        >
          <div className="container flex items-center gap-3 py-3 md:max-w-none md:px-4">
            <div className="relative">
              <div className="w-11 h-11 rounded-xl gradient-gold flex items-center justify-center shadow-glow">
                <ShoppingBag className="w-5 h-5 text-primary-foreground" />
              </div>
              {totalUnits > 0 && (
                <span className="absolute -top-1 -right-1 bg-accent text-accent-foreground text-[10px] font-black rounded-full min-w-5 h-5 px-1 flex items-center justify-center shadow-md animate-claim-pop">
                  {totalUnits}
                </span>
              )}
            </div>
            <div className="flex-1 text-left min-w-0">
              {activeClaims.length === 0 ? (
                <>
                  <p className="text-sm font-semibold">Your cart is empty</p>
                  <p className="text-xs text-muted-foreground">Tap any listing to claim it</p>
                </>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">
                    {totalUnits} unit{totalUnits === 1 ? "" : "s"} claimed
                  </p>
                  <p className="font-display text-lg font-bold text-primary leading-tight tabular-nums">
                    {CURRENCY}{grandTotal.toFixed(0)}
                  </p>
                </>
              )}
            </div>
            <div
              className={
                activeClaims.length === 0
                  ? "px-4 h-11 rounded-xl bg-muted text-muted-foreground font-bold flex items-center gap-1.5 text-sm opacity-60"
                  : "px-4 h-11 rounded-xl bg-success text-success-foreground font-bold flex items-center gap-1.5 text-sm shadow-claim"
              }
            >
              <MessageCircle className="w-4 h-4" />
              Checkout
            </div>
          </div>
        </button>
      </SheetTrigger>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className="w-full sm:max-w-md flex flex-col max-h-[90dvh] rounded-t-2xl sm:max-h-none sm:rounded-none pb-[max(1.5rem,env(safe-area-inset-bottom))]"
      >
        <SheetHeader>
          <SheetTitle>Your Claims</SheetTitle>
          <SheetDescription asChild>
            <div>
              {buyerName ? `Claiming as ${buyerName}` : "Items you've claimed in this sale"}
              <span className="block text-xs text-muted-foreground mt-1">
                <AlertTriangle className="inline-block w-3 h-3 mr-1 text-primary" />
                Claims must be purchased within {CLAIM_DURATION_MINUTES} minutes.
              </span>
              <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                <Truck className="inline-block w-3 h-3 text-secondary" />
                Live Delhivery shipping calculated by pincode below.
              </span>
            </div>
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto -mx-6 px-6 my-4 space-y-2">
          {activeClaims.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <ShoppingBag className="w-12 h-12 mx-auto mb-3 opacity-40" />
              <p>No claims yet. Tap any listing to claim it!</p>
            </div>
          ) : (
            activeClaims.map((claim) => {
              const card = cardById[claim.card_id];
              const lineTotal = claim.quantity * Number(claim.unit_price);

              return (
                <div key={claim.id} className="flex items-center gap-3 p-2 rounded-lg bg-muted/40 border border-border">
                  {card?.photo_url && (
                    <img src={card.photo_url} alt={card.name} className="w-12 h-16 object-cover rounded" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{card?.name ?? "Listing removed"}</p>
                    <p className="text-xs text-muted-foreground truncate">
                      Qty {claim.quantity} {card?.condition ? `• ${card.condition}` : ''}
                    </p>
                    {card?.is_preorder && (
                      <p className="text-xs font-semibold text-secondary flex items-center gap-1">
                        <Truck className="w-3 h-3" /> Pre-order · ships in {PREORDER_SHIPPING_TEXT}
                      </p>
                    )}
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-primary">{CURRENCY}{lineTotal.toFixed(0)}</p>
                      <ClaimCountdown
                        claimedAt={claim.claimed_at}
                        onExpired={() => {
                          toast.warning("Claim expired", { description: `${card?.name ?? "Item"} was released.` });
                          onUnclaim(claim);
                        }}
                        className="text-[10px] px-1.5 py-0.5"
                      />
                    </div>
                  </div>
                  <Button size="icon" variant="ghost" onClick={() => onUnclaim(claim)}>
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              );
            })
          )}
        </div>

        <SheetFooter className="border-t border-border pt-4 flex-col gap-3 sm:flex-col">
          {activeClaims.length > 0 && (
            <div className="w-full space-y-2.5">
              <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-secondary" />
                    {selectedAddress ? "Delivery Address" : (
                      <>
                        Pincode <span className="text-destructive">*</span>
                        <span className="font-normal text-muted-foreground">(Address optional)</span>
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAddressDialogOpen(true)}
                    className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-0.5"
                  >
                    {selectedAddress ? (addresses.length > 1 ? "Change / Add" : "Edit / Add") : (
                      <>
                        <Plus className="w-3 h-3" /> Add Address
                      </>
                    )}
                  </button>
                </div>
                {selectedAddress ? (
                  <p className="text-[11px] text-muted-foreground leading-snug">
                    <span className="font-semibold text-foreground">{selectedAddress.label}:</span>{" "}
                    {selectedAddress.recipient_name}, {selectedAddress.address_line1}, {selectedAddress.city} – {selectedAddress.pincode}
                  </p>
                ) : (
                  <Input
                    id="buyer-pincode"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    aria-required="true"
                    aria-invalid={pincode.length > 0 && !isValidPin}
                    placeholder="Enter 6-digit pincode (required)"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    className={`h-9 text-sm tabular-nums ${pincode.length > 0 && !isValidPin ? "border-destructive focus-visible:ring-destructive" : ""}`}
                  />
                )}
                {!selectedAddress && pincode.length > 0 && !isValidPin && (
                  <p className="text-[11px] text-destructive">Enter a valid 6-digit Indian pincode.</p>
                )}
                {quoteError && (
                  <p className="text-[11px] text-destructive">{quoteError}</p>
                )}
                {quote && !quoteLoading && (
                  <p className="text-[11px] text-muted-foreground">
                    via Delhivery Surface
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="font-display tabular-nums">{CURRENCY}{subtotal.toFixed(0)}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground">Shipping</span>
                  <span className="font-display tabular-nums flex items-center gap-1.5">
                    {quoteLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                        <span className="text-xs text-muted-foreground">Calculating...</span>
                      </>
                    ) : shippingFee !== null ? (
                      `${CURRENCY}${shippingFee}`
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {isValidPin ? "TBD" : "Enter pincode"}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-1.5 border-t border-border">
                  <span className="font-semibold">Total{shippingFee === null ? " (excl. shipping)" : ""}</span>
                  <span className="font-display text-2xl font-bold text-primary tabular-nums">{CURRENCY}{grandTotal.toFixed(0)}</span>
                </div>
              </div>
            </div>
          )}
          {hasPreorderItems && (
            <p className="text-sm text-secondary flex items-center gap-1 justify-center text-center">
              <Truck className="w-4 h-4 flex-shrink-0" />
              Your cart includes pre-order item{activeClaims.filter((c) => cardById[c.card_id]?.is_preorder).length === 1 ? "" : "s"} — ships in {PREORDER_SHIPPING_TEXT}.
            </p>
          )}
          {hasExpiredClaims && (
            <p className="text-sm text-destructive flex items-center gap-1 justify-center">
              <AlertTriangle className="w-4 h-4" /> Some claims have expired. Please unclaim them.
            </p>
          )}
          {activeClaims.length > 0 && (
            canFinalize ? (
              <Button
                asChild
                className="w-full h-12 bg-success hover:bg-success/90 text-success-foreground font-bold text-base"
              >
                <a href={waLink} target="_blank" rel="noopener noreferrer" onClick={handleFinalize}>
                  <MessageCircle className="w-5 h-5 mr-2" />
                  Finalize via WhatsApp
                </a>
              </Button>
            ) : (
              <Button
                type="button"
                disabled
                className="w-full h-12 bg-success text-success-foreground font-bold text-base opacity-60"
              >
                {quoteLoading ? (
                  <>
                    <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                    Calculating shipping...
                  </>
                ) : hasExpiredClaims ? (
                  <>
                    <AlertTriangle className="w-5 h-5 mr-2" />
                    Remove Expired Claims
                  </>
                ) : (
                  <>
                    <MapPin className="w-5 h-5 mr-2" />
                    Enter Pincode to Checkout
                  </>
                )}
              </Button>
            )
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
    <AddressManagerDialog
      open={addressDialogOpen}
      onOpenChange={setAddressDialogOpen}
      sessionId={sessionId}
      defaultName={buyerName}
      defaultPhone={buyerPhone}
      addresses={addresses}
      selectedId={selectedAddressId}
      onSelect={handleSelectAddress}
      onChanged={setAddresses}
    />
    </>
  );
}
