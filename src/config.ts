// Update SELLER_WHATSAPP with your full international number (digits only, no +).
// Example: India 91, then 10-digit number => "919876543210"
export const SELLER_WHATSAPP = "918859744828";
// Buyers enter their phone without a country code (see NameGate) -- assumed
// to be this country when building a wa.me link for them.
export const DEFAULT_COUNTRY_CODE = "91";
export const SELLER_NAME = "Yanks TCG";
export const INSTAGRAM_HANDLE = "yankstcg";
export const INSTAGRAM_PROFILE_URL = `https://www.instagram.com/${INSTAGRAM_HANDLE}/`;
export const INSTAGRAM_REVIEWS_HIGHLIGHT_URL =
  "https://www.instagram.com/stories/highlights/18572653933005150/";
export const WHATSAPP_GROUP_LINK =
  "https://chat.whatsapp.com/DCAoFdgfAP79GmT7vBEXYu";
export const HOT_WHEELS_SITE_URL = "https://yanks-diecast.vercel.app";
export const CURRENCY = "₹";
export const CLAIM_DURATION_MINUTES = 10; // Units must be purchased within this time
export const ORIGIN_PINCODE = "248006"; // Delhivery One pickup location (Dehradun)

// Pre-order shipping window shown to buyers and admins.
export const PREORDER_MAX_DAYS = 7;
export const PREORDER_SHIPPING_TEXT = `${PREORDER_MAX_DAYS} days or sooner`;

// Pokémon 30th Celebration Night Edition UPC part-out pre-order items.
export const NIGHT_UPC_PREORDER_IDS = new Set([
  "89ae4c9c-204f-4bb3-a6d3-70570f187f07", // Regular Booster Pack
  "fe71492b-6a1d-48ea-b7bd-75657a2856f8", // Classic Collection Booster Pack
  "211cf5b1-98a1-473f-a260-67e42081c76a", // Promo Set
  "15b87ef3-3227-479b-8b39-93972a4e4fba", // Playmat
  "b5db8c0f-cf53-427e-9596-1b1300b9cb16", // Empty Display Case
  "080bc317-b780-4519-abed-94a50126048c", // Card Sleeves
  "9f7660b0-c417-457d-8065-c575d357e0af", // Metal Coin
  "b0cfa725-5fbe-4fee-8447-31a4188b5bce", // Damage-Counter Dice Set
  "e1fa4ca4-e614-4a81-8efa-781951d3f07a", // Deck Box
]);

export const NIGHT_UPC_PREORDER_NOTE =
  "This is a pre-order item from our incoming Pokémon 30th Celebration Night Edition UPC shipment and will ship once inventory arrives. Full payment is required at checkout to confirm your reservation.";

export const CARD_CONDITIONS = [
  "Near Mint",
  "Lightly Played",
  "Moderately Played",
  "Heavily Played",
  "Damaged",
] as const;

// What kind of listing this is. "card" and "slab" both get the full
// single-card fields (TCG database search, card number, rarity) since a
// slab is still a specific card, just graded/encapsulated -- it additionally
// gets the grading fields (see GRADING_COMPANIES/VISUAL_TIERS below).
// Sealed product and accessories skip the card-identity fields entirely.
export const ITEM_TYPES = [
  { value: "card", label: "Single Card" },
  { value: "slab", label: "Graded Slab" },
  { value: "sealed_product", label: "Sealed Product (Box / Pack / ETB / Tin)" },
  { value: "accessory", label: "Accessory / Other" },
] as const;

export const INVENTORY_STATUSES = [
  { value: "in_stock", label: "In Stock (Purchasable)" },
  { value: "coming_soon", label: "Coming Soon (Not Purchasable)" },
] as const;

export const COMING_SOON_BADGE_LABEL = "COMING SOON";
export const COMING_SOON_BUTTON_LABEL = "Coming Soon";

// Matches the Supabase project's storage upload limit (free-tier default).
// Videos are compressed client-side before upload to try to stay under this,
// but very long/high-res clips can still exceed it after compression.
export const MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024;

// Slabs (graded cards). Grade itself stays free text in the form (see
// EditCardDialog/Admin) since scales differ across companies -- PSA/BGS/SGC
// top out at "10", CGC's top grade is "10 Pristine", BGS also has "10 Black
// Label" above plain "10". Trying to encode that as one shared enum caused
// more special-casing than it saved.
export const GRADING_COMPANIES = ["PSA", "CGC", "BGS", "SGC", "Other"] as const;

// Visual tier is set by the admin per listing (any listing type, not just
// slabs) rather than derived automatically -- keeps editorial control over
// which listings get the standout shimmer treatment. Values stay top_grade/
// low_pop for historical reasons (originated as slab-only), but they apply
// to any listing now.
export const VISUAL_TIERS = [
  { value: "standard", label: "Standard" },
  { value: "top_grade", label: "Gold Shimmer" },
  { value: "low_pop", label: "Holo Shimmer" },
] as const;

export const SHIPPING_TIERS = [
  { value: "auto", label: "Auto-detect (by type/name)" },
  { value: "mailer", label: "Bubble Mailer (8×10\", 500g)" },
  { value: "small", label: "Small Box (7×5.25×4.25\", 600g)" },
  { value: "large", label: "Large Box (12×10×8\", 3.15 kg)" },
  { value: "oversized", label: "Oversized Box (15×11×9\", 4.87 kg)" },
] as const;

// SALE_START_TIME is now managed via the Admin UI and stored in Supabase.

// Bidding / auctions. ₹100 is a hard floor enforced in the DB (place_bid,
// chk_starting_price_floor, chk_bid_increment_floor) -- these are just the
// admin form's pre-filled defaults.
export const MIN_BID_AMOUNT = 100;
export const DEFAULT_STARTING_PRICE = 100;
export const DEFAULT_BID_INCREMENT = 100;
export const BID_DISCLAIMER =
  "Please bid responsibly — by placing a bid, you're committing to pay the full amount if you win. If you win, we'll contact you on WhatsApp to complete your order. To keep things fair for everyone, we may not be able to let winners who don't complete payment bid again in the future. Thanks for understanding!";

// Web Push public key -- safe to expose in client code, it only identifies
// this app to the push service. Its private counterpart lives only as the
// notify-auction-winner Edge Function's VAPID_PRIVATE_KEY secret. Generated
// with `npx web-push generate-vapid-keys` -- if you ever rotate it, both
// halves must be updated together.
export const VAPID_PUBLIC_KEY = "BKRro_CmmMstwdRJwngEKO1PLPghx2PcSBhfSUs6UFy4UQcfWozLsOg6fOBgMuNpJl8urcW5huczYHk42Ng7XAQ";
