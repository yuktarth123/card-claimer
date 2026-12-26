import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";

type Card = Database["public"]["Tables"]["cards"]["Row"];
type Claim = Database["public"]["Tables"]["claims"]["Row"];

export type ShippingMode = "S" | "E";

export interface ShippingEstimate {
  weightGrams: number;
  boxLabel: string;
  packingFee: number;
}

export const PACKING_BUFFERS = {
  mailer: 20,    // 8×10" bubble mailer + cardboard sandwich + tape
  small: 30,     // 7×5.25×4.25" Gurez box + bubble wrap + tape
  large: 65,     // 12×10×8" Gurez box + thick bubble wrap + tape
  oversized: 85, // 15×11×9" Gurez box + thick bubble wrap + tape
} as const;

export interface DelhiveryQuote {
  shipping_fee: number;
  exact_total: number;
  gross_amount: number;
  zone: string | null;
  charged_weight: number;
  mode: ShippingMode;
  origin_pin: string;
  dest_pin: string;
  estimated: boolean;
}

// Chargeable weights match Yanks TCG's actual Gurez packaging (volumetric L×B×H cm / 5000):
// - Bubble mailer (8×10"): 500g minimum — singles, promos, coins, dice, sleeves, 1–5 packs
// - Small box (7×5.25×4.25"): ~510g vol → 600g — bundles, Gem 6, 151C slim box, high-class acrylic case, deck box, slabs, 6–20 packs
// - Large box (12×10×8"): ~3,150g vol — JP/EN booster boxes, ETBs, Day Box, 3-pack blisters, Series 3, standard acrylic case, 21+ packs
// - Oversized box (15×11×9"): ~4,870g vol — UPC, empty display case, Mega Feraligatr ex box, binders, Deluxe Pin, rolled playmat
function itemPackagingTier(card: Card | undefined): "mailer" | "small" | "large" | "oversized" {
  if (!card) return "mailer";

  // Prefer explicit DB value set in /admin so new products never require a redeploy.
  const explicit = card.shipping_tier;
  if (explicit === "mailer" || explicit === "small" || explicit === "large" || explicit === "oversized") {
    return explicit;
  }

  const name = (card.name ?? "").toLowerCase();
  const cat = (card.category ?? "").toLowerCase();

  // Check oversized first (most specific)
  if (
    name.includes("ultra-premium") ||
    name.includes("upc") ||
    name.includes("display case") ||
    name.includes("mega feraligatr") ||
    name.includes("binder collection") ||
    name.includes("deluxe pin") ||
    name.includes("playmat") ||
    cat.includes("upc") ||
    cat.includes("playmat") ||
    cat.includes("display case")
  ) {
    return "oversized";
  }

  // Check compact box exceptions BEFORE the broad "booster box" match
  if (
    card.item_type === "slab" ||
    name.includes("slim booster") ||
    name.includes("151 c") ||
    name.includes("151c") ||
    name.includes("high class") ||
    name.includes("deck box") ||
    name.includes("booster bundle") ||
    name.includes("gem 6") ||
    cat === "booster bundle" ||
    cat === "sealed box" ||
    cat === "graded slab" ||
    cat === "deck box"
  ) {
    return "small";
  }

  // Standard JP 30-pack boxes (~5.6×5.5×1.7"), EN 36-pack boxes (~5.5×5.0×3.2"), ETBs, square boxes & blisters
  if (
    name.includes("etb") ||
    name.includes("elite trainer") ||
    name.includes("booster box") ||
    name.includes("pokemon day") ||
    name.includes("pokémon day") ||
    name.includes("3-pack blister") ||
    name.includes("blister") ||
    name.includes("series 3") ||
    cat === "etb" ||
    cat === "booster box" ||
    cat === "blister pack" ||
    cat === "collection box"
  ) {
    return "large";
  }

  return "mailer";
}

export function estimateCartShipping(
  claims: Claim[],
  cardById: Record<string, Card>
): ShippingEstimate {
  if (claims.length === 0) {
    return { weightGrams: 500, boxLabel: "Bubble Mailer", packingFee: PACKING_BUFFERS.mailer };
  }

  let hasOversized = false;
  let hasLarge = false;
  let hasSmall = false;
  let packUnits = 0;
  let totalWeight = 0;

  for (const claim of claims) {
    const card = cardById[claim.card_id];
    const qty = Math.max(1, claim.quantity);
    const tier = itemPackagingTier(card);

    const customUnitWeight =
      card?.weight_grams && card.weight_grams > 0 ? card.weight_grams : null;

    if (tier === "oversized") {
      hasOversized = true;
      totalWeight += (customUnitWeight ?? 1800) * qty;
    } else if (tier === "large") {
      hasLarge = true;
      totalWeight += (customUnitWeight ?? 950) * qty;
    } else if (tier === "small") {
      hasSmall = true;
      totalWeight += (customUnitWeight ?? (card?.item_type === "slab" ? 250 : 400)) * qty;
    } else {
      const cat = (card?.category ?? "").toLowerCase();
      if (cat === "booster pack" || (card?.name ?? "").toLowerCase().includes("booster pack")) {
        packUnits += qty;
        totalWeight += (customUnitWeight ?? 40) * qty;
      } else {
        totalWeight += (customUnitWeight ?? 60) * qty;
      }
    }
  }

  if (packUnits >= 21) hasLarge = true;
  else if (packUnits >= 6) hasSmall = true;

  if (hasOversized) {
    return {
      weightGrams: Math.max(4870, totalWeight),
      boxLabel: "Large Collector Box",
      packingFee: PACKING_BUFFERS.oversized,
    };
  }
  if (hasLarge) {
    return {
      weightGrams: Math.max(3150, totalWeight),
      boxLabel: "Sealed Box Package",
      packingFee: PACKING_BUFFERS.large,
    };
  }
  if (hasSmall) {
    return {
      weightGrams: Math.max(600, totalWeight),
      boxLabel: "Rigid Box",
      packingFee: PACKING_BUFFERS.small,
    };
  }
  return {
    weightGrams: Math.max(500, totalWeight),
    boxLabel: "Bubble Mailer",
    packingFee: PACKING_BUFFERS.mailer,
  };
}

export async function fetchDelhiveryQuote(
  destPin: string,
  weightGrams: number,
  mode: ShippingMode
): Promise<{ data: DelhiveryQuote | null; error: string | null }> {
  const { data, error } = await supabase.functions.invoke<DelhiveryQuote & { error?: string }>(
    "get-shipping-quote",
    {
      body: {
        dest_pin: destPin,
        weight_grams: weightGrams,
        mode,
      },
    }
  );

  if (error) {
    let msg = "Could not fetch shipping estimate right now.";
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.clone === "function") {
      try {
        const body = (await ctx.clone().json()) as { error?: string };
        if (typeof body?.error === "string" && body.error.trim()) {
          msg = body.error.trim();
        }
      } catch {
        // Leave fallback message when the error response isn't JSON.
      }
    }
    return { data: null, error: msg };
  }
  if (!data || typeof data.shipping_fee !== "number") {
    return { data: null, error: data?.error || "Shipping unavailable for this pincode." };
  }
  return { data, error: null };
}
