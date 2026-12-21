import { describe, it, expect } from "vitest";
import { isComingSoon, shouldMaskPrice, isPurchasable, formatInr, buildNotifyWhatsAppLink, isValidEmail } from "@/lib/inventory";

describe("coming soon inventory helpers", () => {
  const comingSoonItem = {
    id: "abc-123",
    name: "30th Celebration Ultra-Premium Collection (Day Edition)",
    status: "coming_soon",
    category: "Sealed Box / UPC",
    card_set: "30th Celebration",
    price: 38000,
    sale_price: null,
    quantity_available: 1,
  };

  const inStockItem = {
    id: "def-456",
    name: "Fusion Arts Booster Box",
    status: "in_stock",
    category: "Booster Box",
    card_set: null,
    price: 34999,
    sale_price: null,
    quantity_available: 2,
  };

  it("identifies coming_soon items correctly", () => {
    expect(isComingSoon(comingSoonItem)).toBe(true);
    expect(isComingSoon(inStockItem)).toBe(false);
    expect(isComingSoon({ status: undefined })).toBe(false);
    expect(isComingSoon(null)).toBe(false);
  });

  it("blocks purchasing coming_soon items even with positive stock", () => {
    expect(isPurchasable(comingSoonItem)).toBe(false);
    expect(isPurchasable(inStockItem)).toBe(true);
    expect(isPurchasable({ ...inStockItem, quantity_available: 0 })).toBe(false);
  });

  it("formats INR prices with Indian comma grouping", () => {
    expect(formatInr(38000)).toBe("₹38,000");
    expect(formatInr(19999)).toBe("₹19,999");
    expect(formatInr(750)).toBe("₹750");
    expect(formatInr("219999")).toBe("₹2,19,999");
  });

  it("masks price for coming_soon items unless is_preorder is true", () => {
    expect(shouldMaskPrice({ status: "coming_soon", is_preorder: false })).toBe(true);
    expect(shouldMaskPrice({ status: "coming_soon", is_preorder: true })).toBe(false);
    expect(shouldMaskPrice({ status: "in_stock", is_preorder: false })).toBe(false);
    expect(shouldMaskPrice({ status: "in_stock", is_preorder: true })).toBe(false);
  });

  it("builds a pre-filled WhatsApp notify link with masked price when not preorder", () => {
    const url = buildNotifyWhatsAppLink({ ...comingSoonItem, is_preorder: false }, "Ash");
    expect(url).toMatch(/^https:\/\/wa\.me\/918859744828\?text=/);
    const decoded = decodeURIComponent(url.split("?text=")[1]);
    expect(decoded).toContain("Ash");
    expect(decoded).toContain(comingSoonItem.name);
    expect(decoded).toContain("Revealing soon");
    expect(decoded).not.toContain("₹38,000");
    expect(decoded).toContain("/item/abc-123");
  });

  it("includes est. drop price in WhatsApp notify link for coming_soon preorder items", () => {
    const url = buildNotifyWhatsAppLink({ ...comingSoonItem, is_preorder: true }, "Ash");
    const decoded = decodeURIComponent(url.split("?text=")[1]);
    expect(decoded).toContain("₹38,000");
  });

  it("validates email addresses for coming soon notifications", () => {
    expect(isValidEmail("trainer@yankstcg.com")).toBe(true);
    expect(isValidEmail("  Ash.Ketchum+tcg@gmail.com  ")).toBe(true);
    expect(isValidEmail("")).toBe(false);
    expect(isValidEmail("not-an-email")).toBe(false);
    expect(isValidEmail("a@b")).toBe(false);
    expect(isValidEmail("bad space@example.com")).toBe(false);
  });
});
