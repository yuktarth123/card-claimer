import { CURRENCY, SELLER_NAME, SELLER_WHATSAPP } from "@/config";
import { buildWhatsAppLink } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";

export type InventoryStatus = "in_stock" | "coming_soon";

interface InventoryLike {
  id: string;
  name: string;
  status?: string | null;
  category?: string | null;
  card_set?: string | null;
  price: number | string;
  sale_price?: number | string | null;
  quantity_available: number;
}

export function isComingSoon(card: Pick<InventoryLike, "status"> | null | undefined): boolean {
  return card?.status === "coming_soon";
}

export function shouldMaskPrice(
  card: Pick<InventoryLike, "status"> & { is_preorder?: boolean | null } | null | undefined
): boolean {
  return isComingSoon(card) && !card?.is_preorder;
}

export function isPurchasable(card: Pick<InventoryLike, "status" | "quantity_available"> | null | undefined): boolean {
  if (!card) return false;
  if (isComingSoon(card)) return false;
  return card.quantity_available > 0;
}

export function formatInr(amount: number | string): string {
  const num = Number(amount);
  if (!Number.isFinite(num)) return `${CURRENCY}0`;
  return `${CURRENCY}${Math.round(num).toLocaleString("en-IN")}`;
}

export function buildNotifyWhatsAppLink(
  card: InventoryLike & { is_preorder?: boolean | null },
  buyerName?: string
): string {
  const effectivePrice = card.sale_price !== null && card.sale_price !== undefined ? Number(card.sale_price) : Number(card.price);
  const origin = typeof window !== "undefined" ? window.location.origin : "https://yanks-tcg.vercel.app";
  const itemUrl = `${origin}/item/${card.id}`;
  const greeting = buyerName ? `Hi ${SELLER_NAME}! I'm ${buyerName}.` : `Hi ${SELLER_NAME}!`;
  const details = [card.category, card.card_set].filter(Boolean).join(" • ");
  const priceLine = shouldMaskPrice(card)
    ? `• Drop Price: Revealing soon`
    : `• Est. Drop Price: ${formatInr(effectivePrice)}`;
  const message = `${greeting}\n\nPlease notify me when this incoming item goes live:\n• ${card.name}${details ? ` (${details})` : ""}\n${priceLine}\n${itemUrl}`;
  return buildWhatsAppLink(SELLER_WHATSAPP, message);
}

/** Records a WhatsApp notify opt-in in Supabase without blocking navigation. */
export function recordNotifyOptIn(
  cardId: string,
  options?: {
    buyerName?: string;
    buyerPhone?: string;
    sessionId?: string;
    source?: "card_tile" | "detail_page";
  }
): void {
  if (typeof window === "undefined") return;
  const buyerName = options?.buyerName || localStorage.getItem("tcg_buyer_name") || null;
  const buyerPhone = options?.buyerPhone || localStorage.getItem("tcg_buyer_phone") || null;
  const sessionId = options?.sessionId || localStorage.getItem("tcg_buyer_session") || null;
  const source = options?.source ?? "card_tile";

  supabase
    .rpc("record_notify_opt_in", {
      _card_id: cardId,
      _buyer_name: buyerName,
      _buyer_phone: buyerPhone,
      _session_id: sessionId,
      _source: source,
    })
    .then(({ error }) => {
      if (error) console.error("Error recording notify opt-in:", error);
    });
}
