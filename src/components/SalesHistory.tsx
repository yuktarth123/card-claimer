import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Database } from "@/integrations/supabase/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Receipt, Search, MessageCircle, PackageCheck, Gavel, Trash2, Loader2, AlertTriangle, Download, Truck, ExternalLink, MapPin } from "lucide-react";
import { Label } from "@/components/ui/label";
import { CURRENCY, SELLER_NAME } from "@/config";
import { buildWhatsAppLink } from "@/lib/utils";
import { downloadCsv } from "@/lib/csv";
import { fetchDelhiveryQuote } from "@/lib/shipping";
import { SafeThumb } from "@/components/SafeThumb";
import { format } from "date-fns";
import { toast } from "sonner";
import MediaCarouselDialog from "./MediaCarouselDialog";

type Transaction = Database["public"]["Tables"]["transactions"]["Row"];

interface Order {
  order_id: string;
  buyer_name: string;
  buyer_phone: string | null;
  transaction_date: string;
  sale_id: string | null;
  items: Transaction[];
  total: number;
}

const ALL = "__all__";
const NO_SALE = "__none__";

// Everything checked out together (one WhatsApp finalize, or one manual
// "mark as sold") shares an order_id -- group line items back into orders.
function groupIntoOrders(transactions: Transaction[]): Order[] {
  const map = new Map<string, Order>();
  for (const t of transactions) {
    const existing = map.get(t.order_id);
    if (existing) {
      existing.items.push(t);
      existing.total += Number(t.final_price);
    } else {
      map.set(t.order_id, {
        order_id: t.order_id,
        buyer_name: t.buyer_name,
        buyer_phone: t.buyer_phone,
        transaction_date: t.transaction_date,
        sale_id: t.sale_id,
        items: [t],
        total: Number(t.final_price),
      });
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(b.transaction_date).getTime() - new Date(a.transaction_date).getTime()
  );
}

interface OrderShipping {
  order_id: string;
  recipient_name: string;
  phone: string;
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string;
  pincode: string;
  box_label: string | null;
  weight_grams: number;
  shipping_fee: number | null;
  delhivery_awb: string | null;
  delhivery_status: string | null;
  delhivery_error: string | null;
  shipped_at: string | null;
}

const BOX_PRESETS = [
  { key: "mailer", label: "Bubble Mailer (8×10\")", weight: 500, l: 25, w: 20, h: 4 },
  { key: "small", label: "Small Box (7×5.25×4.25\")", weight: 600, l: 18, w: 13, h: 11 },
  { key: "large", label: "Large Box (12×10×8\")", weight: 3150, l: 31, w: 26, h: 20 },
  { key: "oversized", label: "Oversized Box (15×11×9\")", weight: 4870, l: 38, w: 28, h: 23 },
] as const;

export function SalesHistory() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [shippingByOrder, setShippingByOrder] = useState<Record<string, OrderShipping>>({});
  const [sales, setSales] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [saleFilter, setSaleFilter] = useState(ALL);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [lightbox, setLightbox] = useState<{ urls: string[]; index: number } | null>(null);
  const [shipTarget, setShipTarget] = useState<Order | null>(null);
  const [shipName, setShipName] = useState("");
  const [shipPhone, setShipPhone] = useState("");
  const [shipLine1, setShipLine1] = useState("");
  const [shipLine2, setShipLine2] = useState("");
  const [shipCity, setShipCity] = useState("");
  const [shipState, setShipState] = useState("");
  const [shipPin, setShipPin] = useState("");
  const [shipBoxKey, setShipBoxKey] = useState<string>("small");
  const [shipWeight, setShipWeight] = useState("600");
  const [shipMode, setShipMode] = useState<"S" | "E">("S");
  const [surfaceQuote, setSurfaceQuote] = useState<number | null>(null);
  const [expressQuote, setExpressQuote] = useState<number | null>(null);
  const [shipQuoteLoading, setShipQuoteLoading] = useState(false);
  const [shipQuoteError, setShipQuoteError] = useState<string | null>(null);
  const [shippingBusy, setShippingBusy] = useState(false);

  const fetchTransactions = async () => {
    const [{ data, error }, { data: shipRows }] = await Promise.all([
      supabase
        .from("transactions")
        .select("*")
        .order("transaction_date", { ascending: false })
        .limit(1000),
      (supabase as any).from("order_shipping").select("*"),
    ]);
    if (error) console.error("Error fetching sales history:", error);
    else if (data) setTransactions(data);
    if (Array.isArray(shipRows)) {
      const map: Record<string, OrderShipping> = {};
      for (const r of shipRows as OrderShipping[]) map[r.order_id] = r;
      setShippingByOrder(map);
    }
    setLoading(false);
  };

  const openShipDialog = (o: Order) => {
    const existing = shippingByOrder[o.order_id];
    setShipTarget(o);
    setShipName(existing?.recipient_name || o.buyer_name || "");
    setShipPhone(existing?.phone || o.buyer_phone || "");
    setShipLine1(existing?.address_line1 || "");
    setShipLine2(existing?.address_line2 || "");
    setShipCity(existing?.city || "");
    setShipState(existing?.state || "");
    setShipPin(existing?.pincode || "");
    const wt = existing?.weight_grams ?? 600;
    const preset = wt >= 4000 ? "oversized" : wt >= 2000 ? "large" : wt > 550 ? "small" : "mailer";
    setShipBoxKey(preset);
    setShipWeight(String(wt));
    setShipMode("S");
    setSurfaceQuote(null);
    setExpressQuote(null);
    setShipQuoteError(null);

    // Pre-fill from buyer's saved address book if this order doesn't have shipping saved yet.
    const buyerSessionId = o.items.find((i) => i.buyer_session_id)?.buyer_session_id ?? null;
    if (!existing?.address_line1 && buyerSessionId) {
      (supabase as any)
        .from("buyer_addresses")
        .select("*")
        .eq("buyer_session_id", buyerSessionId)
        .order("is_default", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1)
        .then(({ data }: { data: any[] | null }) => {
          const saved = data?.[0];
          if (!saved) return;
          setShipName((prev) => prev || saved.recipient_name || "");
          setShipPhone((prev) => prev || saved.phone || "");
          setShipLine1((prev) => prev || saved.address_line1 || "");
          setShipLine2((prev) => prev || saved.address_line2 || "");
          setShipCity((prev) => prev || saved.city || "");
          setShipState((prev) => prev || saved.state || "");
          setShipPin((prev) => prev || saved.pincode || "");
        });
    }
  };

  const handleCreateShipment = async () => {
    if (!shipTarget) return;
    const cleanPhone = shipPhone.replace(/\D/g, "").slice(-10);
    const cleanPin = shipPin.replace(/\D/g, "").slice(0, 6);
    if (!shipName.trim() || !shipLine1.trim() || !shipCity.trim() || !shipState.trim()) {
      toast.error("Name, street address, city, and state are required.");
      return;
    }
    if (cleanPhone.length !== 10 || !/^[1-9][0-9]{5}$/.test(cleanPin)) {
      toast.error("Enter a valid 10-digit phone and 6-digit pincode.");
      return;
    }
    const preset = BOX_PRESETS.find((b) => b.key === shipBoxKey) ?? BOX_PRESETS[1];
    setShippingBusy(true);
    const selectedFee = shipMode === "E" ? expressQuote : surfaceQuote;
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean; awb?: string; error?: string }>(
      "create-delhivery-shipment",
      {
        body: {
          order_id: shipTarget.order_id,
          recipient_name: shipName.trim(),
          phone: cleanPhone,
          address_line1: shipLine1.trim(),
          address_line2: shipLine2.trim() || "",
          city: shipCity.trim(),
          state: shipState.trim(),
          pincode: cleanPin,
          weight_grams: Math.max(100, Math.round(Number(shipWeight) || preset.weight)),
          length_cm: preset.l,
          width_cm: preset.w,
          height_cm: preset.h,
          shipping_mode: shipMode,
          shipping_fee: selectedFee,
          total_amount: shipTarget.total,
          quantity: shipTarget.items.reduce((s, i) => s + i.quantity, 0),
          products_desc: shipTarget.items.map((i) => i.card_name).filter(Boolean).join(", "),
        },
      }
    );
    setShippingBusy(false);
    if (error || !data?.ok || !data.awb) {
      let msg = data?.error || error?.message || "Delhivery shipment failed.";
      const ctx = (error as { context?: Response } | null)?.context;
      if (!data?.error && ctx && typeof ctx.clone === "function") {
        try {
          const body = (await ctx.clone().json()) as { error?: string };
          if (typeof body?.error === "string" && body.error.trim()) msg = body.error.trim();
        } catch {
          // Leave fallback message when the error response isn't JSON.
        }
      }
      toast.error(msg);
      fetchTransactions();
      return;
    }

    // Bind manually entered address back to the buyer's saved address book (best-effort).
    let savedToProfile = false;
    const buyerSessionId = shipTarget.items.find((i) => i.buyer_session_id)?.buyer_session_id ?? null;
    if (buyerSessionId) {
      try {
        await (supabase as any)
          .from("order_shipping")
          .update({ buyer_session_id: buyerSessionId })
          .eq("order_id", shipTarget.order_id)
          .is("buyer_session_id", null);

        const { data: existingAddrs } = await (supabase as any)
          .from("buyer_addresses")
          .select("id, address_line1, pincode")
          .eq("buyer_session_id", buyerSessionId);

        const list = (existingAddrs ?? []) as { id: string; address_line1: string; pincode: string }[];
        const normLine1 = shipLine1.trim().toLowerCase();
        const alreadySaved = list.some(
          (a) => a.pincode === cleanPin && (a.address_line1 || "").trim().toLowerCase() === normLine1
        );

        if (!alreadySaved && list.length < 10) {
          const { error: insErr } = await (supabase as any).from("buyer_addresses").insert({
            buyer_session_id: buyerSessionId,
            buyer_phone: cleanPhone,
            label: list.length === 0 ? "Home" : "Saved",
            recipient_name: shipName.trim(),
            phone: cleanPhone,
            address_line1: shipLine1.trim(),
            address_line2: shipLine2.trim() || null,
            city: shipCity.trim(),
            state: shipState.trim(),
            pincode: cleanPin,
            is_default: list.length === 0,
          });
          if (!insErr) savedToProfile = true;
        }
      } catch (e) {
        console.warn("Could not bind address to buyer profile:", e);
      }
    }

    toast.success(
      savedToProfile
        ? `Shipment created! AWB: ${data.awb} · Address saved to buyer's profile.`
        : `Shipment created! AWB: ${data.awb}`
    );
    setShipTarget(null);
    fetchTransactions();
  };

  const trackingWaLinkFor = (o: Order, ship: OrderShipping) => {
    const phone = ship.phone || o.buyer_phone;
    if (!phone || !ship.delhivery_awb) return null;
    const trackUrl = `https://www.delhivery.com/track-v2/package/${ship.delhivery_awb}`;
    const msg = `Hi ${ship.recipient_name}! Your ${SELLER_NAME} order has been packed and booked with Delhivery.\n\nAWB: ${ship.delhivery_awb}\nTrack here: ${trackUrl}`;
    return buildWhatsAppLink(phone, msg);
  };

  const fetchSales = async () => {
    const { data, error } = await supabase.rpc("list_sales");
    if (error) console.error("Error fetching sales list:", error);
    else if (data) setSales((data as any[]).map((s) => ({ id: s.id, name: s.name })));
  };

  useEffect(() => {
    fetchTransactions();
    fetchSales();

    const channel = supabase
      .channel("sales-history-transactions")
      .on("postgres_changes", { event: "*", schema: "public", table: "transactions" }, () => {
        fetchTransactions();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Live Surface vs Express quote fetcher inside admin Ship with Delhivery modal.
  useEffect(() => {
    if (!shipTarget) return;
    const cleanPin = shipPin.replace(/\D/g, "").slice(0, 6);
    const wt = Math.max(100, Math.round(Number(shipWeight) || 500));
    if (!/^[1-9][0-9]{5}$/.test(cleanPin)) {
      setSurfaceQuote(null);
      setExpressQuote(null);
      setShipQuoteError(null);
      setShipQuoteLoading(false);
      return;
    }

    let cancelled = false;
    setShipQuoteLoading(true);
    setShipQuoteError(null);
    const timer = window.setTimeout(async () => {
      const [sRes, eRes] = await Promise.all([
        fetchDelhiveryQuote(cleanPin, wt, "S"),
        fetchDelhiveryQuote(cleanPin, wt, "E"),
      ]);
      if (cancelled) return;
      setSurfaceQuote(sRes.data?.shipping_fee ?? null);
      setExpressQuote(eRes.data?.shipping_fee ?? null);
      if (!sRes.data && !eRes.data) {
        setShipQuoteError(sRes.error || eRes.error || "Could not fetch Delhivery rates.");
      }
      setShipQuoteLoading(false);
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [shipTarget, shipPin, shipWeight]);

  const saleNameById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of sales) map[s.id] = s.name;
    return map;
  }, [sales]);

  const orders = useMemo(() => groupIntoOrders(transactions), [transactions]);

  const filtered = useMemo(() => {
    let rows = orders;

    if (saleFilter === NO_SALE) rows = rows.filter((o) => !o.sale_id);
    else if (saleFilter !== ALL) rows = rows.filter((o) => o.sale_id === saleFilter);

    const q = search.trim().toLowerCase();
    if (q) {
      rows = rows.filter((o) =>
        [
          o.buyer_name,
          o.buyer_phone,
          ...o.items.map((i) => i.card_name),
        ]
          .filter(Boolean)
          .some((f) => f!.toLowerCase().includes(q))
      );
    }

    return rows;
  }, [orders, search, saleFilter]);

  const totalRevenue = useMemo(() => filtered.reduce((sum, o) => sum + o.total, 0), [filtered]);

  const whatsAppLinkFor = (o: Order) => {
    if (!o.buyer_phone) return null;
    const itemSummary = o.items.length === 1 ? o.items[0].card_name : `${o.items.length} items`;
    const message = `Hi ${o.buyer_name}, this is ${SELLER_NAME} regarding your order of ${itemSummary} (${CURRENCY}${o.total.toFixed(0)}).`;
    return buildWhatsAppLink(o.buyer_phone, message);
  };

  const openOrderMedia = (order: Order, clickedUrl?: string) => {
    const urls = order.items.map((i) => i.photo_url).filter((u): u is string => Boolean(u));
    if (urls.length === 0) return;
    const idx = clickedUrl ? Math.max(0, urls.indexOf(clickedUrl)) : 0;
    setLightbox({ urls, index: idx });
  };

  const handleConfirmCancelOrder = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    const { data, error } = await supabase.rpc("admin_cancel_order", {
      _order_id: cancelTarget.order_id,
    });
    setCancelling(false);
    if (error) {
      console.error("Error cancelling order:", error);
      toast.error(error.message || "Failed to cancel order.");
      return;
    }
    const result = (data as { restocked_items?: number; restocked_units?: number; missing_items?: number } | null) ?? {};
    const restockedUnits = Number(result.restocked_units ?? 0);
    const missingItems = Number(result.missing_items ?? 0);
    const summary =
      missingItems > 0
        ? `Order cancelled. Restocked ${restockedUnits} unit${restockedUnits === 1 ? "" : "s"} (${missingItems} deleted listing${missingItems === 1 ? "" : "s"} skipped).`
        : `Order cancelled. Restocked ${restockedUnits} unit${restockedUnits === 1 ? "" : "s"}.`;
    toast.success(summary);
    if (selectedOrder?.order_id === cancelTarget.order_id) {
      setSelectedOrder(null);
    }
    setCancelTarget(null);
    fetchTransactions();
  };

  return (
    <>
      <Card className="gradient-card-bg border-border">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2">
            <Receipt className="w-5 h-5 text-primary" /> Sales History
          </CardTitle>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={filtered.length === 0}
            onClick={() =>
              downloadCsv(
                "yanks-tcg-sales-history.csv",
                ["Order ID", "Date", "Buyer Name", "Phone", "Sale Event", "Item", "Qty", "Price (INR)"],
                filtered.flatMap((o) =>
                  o.items.map((i) => [
                    o.order_id,
                    o.transaction_date,
                    o.buyer_name,
                    o.buyer_phone ?? "",
                    o.sale_id ? saleNameById[o.sale_id] ?? "" : "",
                    i.card_name,
                    i.quantity,
                    Number(i.final_price).toFixed(2),
                  ])
                )
              )
            }
          >
            <Download className="w-3.5 h-3.5 mr-1.5" /> Export CSV
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2 items-center">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search buyer, phone, or item…"
                className="pl-9"
              />
            </div>
            {sales.length > 0 && (
              <Select value={saleFilter} onValueChange={setSaleFilter}>
                <SelectTrigger className="w-[180px]"><SelectValue placeholder="Sale event" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All sale events</SelectItem>
                  <SelectItem value={NO_SALE}>No sale event</SelectItem>
                  {sales.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex items-center gap-4 text-sm text-muted-foreground">
            <span className="flex items-center gap-1">
              <PackageCheck className="w-3.5 h-3.5 text-primary" />
              {filtered.length} order{filtered.length === 1 ? "" : "s"}
            </span>
            <span className="font-display font-bold text-primary tabular-nums">
              {CURRENCY}{totalRevenue.toFixed(0)} total
            </span>
          </div>

          <div className="space-y-2 max-h-[70vh] overflow-y-auto">
            {loading ? (
              <p className="text-sm text-muted-foreground text-center py-8">Loading…</p>
            ) : filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                {orders.length === 0 ? "No sales yet." : "No orders match your search."}
              </p>
            ) : (
              filtered.map((o) => {
                const link = whatsAppLinkFor(o);
                const thumb = o.items.find((i) => i.photo_url)?.photo_url;
                const isAuctionOrder = o.items.some((i) => i.auction_item_id);
                return (
                  <div
                    key={o.order_id}
                    className="flex items-center gap-3 p-2 rounded-lg border border-border bg-background/40 cursor-pointer hover:border-primary/50 transition"
                    onClick={() => setSelectedOrder(o)}
                  >
                    {thumb ? (
                      <button
                        type="button"
                        aria-label={`View image${o.items.length > 1 ? "s" : ""} for ${o.buyer_name}'s order`}
                        className="w-10 h-12 flex-shrink-0 rounded overflow-hidden bg-muted flex items-center justify-center ring-offset-background hover:ring-2 hover:ring-primary transition"
                        onClick={(e) => {
                          e.stopPropagation();
                          openOrderMedia(o, thumb);
                        }}
                      >
                        <SafeThumb src={thumb} alt="" />
                      </button>
                    ) : (
                      <div className="w-10 h-12 flex-shrink-0 rounded overflow-hidden bg-muted flex items-center justify-center">
                        <SafeThumb src={null} />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate flex items-center gap-1.5">
                        {o.buyer_name}
                        {o.buyer_phone && <span className="text-muted-foreground font-normal"> • {o.buyer_phone}</span>}
                        {isAuctionOrder && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-secondary text-secondary-foreground flex-shrink-0">
                            <Gavel className="w-2.5 h-2.5" /> Auction
                          </span>
                        )}
                        {shippingByOrder[o.order_id]?.delhivery_awb ? (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-success/20 text-success flex-shrink-0">
                            <Truck className="w-2.5 h-2.5" /> AWB {shippingByOrder[o.order_id].delhivery_awb}
                          </span>
                        ) : shippingByOrder[o.order_id] ? (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-secondary/20 text-secondary flex-shrink-0">
                            <MapPin className="w-2.5 h-2.5" /> Address
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {o.items.length} item{o.items.length === 1 ? "" : "s"} — {CURRENCY}{o.total.toFixed(0)}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {format(new Date(o.transaction_date), "MMM d, yyyy 'at' h:mm a")}
                        {o.sale_id && saleNameById[o.sale_id] ? ` • ${saleNameById[o.sale_id]}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {link ? (
                        <Button
                          asChild
                          size="sm"
                          className="bg-success hover:bg-success/90 text-success-foreground flex-shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <a href={link} target="_blank" rel="noopener noreferrer">
                            <MessageCircle className="w-4 h-4 mr-1.5" /> WhatsApp
                          </a>
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground flex-shrink-0">No phone</span>
                      )}
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        title="Cancel order & restock items"
                        aria-label={`Cancel ${o.buyer_name}'s order`}
                        className="h-8 w-8 text-destructive hover:bg-destructive/15 hover:text-destructive"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCancelTarget(o);
                        }}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      <Dialog open={!!selectedOrder} onOpenChange={(open) => !open && setSelectedOrder(null)}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col gap-0 p-0 overflow-hidden">
          {selectedOrder && (
            <>
              <DialogHeader className="p-6 pb-3 shrink-0">
                <DialogTitle className="flex items-center gap-2">
                  Order details
                  {selectedOrder.items.some((i) => i.auction_item_id) && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-secondary text-secondary-foreground">
                      <Gavel className="w-2.5 h-2.5" /> Auction
                    </span>
                  )}
                </DialogTitle>
                <DialogDescription>
                  {format(new Date(selectedOrder.transaction_date), "MMM d, yyyy 'at' h:mm a")}
                  {selectedOrder.sale_id && saleNameById[selectedOrder.sale_id]
                    ? ` • ${saleNameById[selectedOrder.sale_id]}`
                    : ""}
                </DialogDescription>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto px-6 space-y-3 pb-4">
              <div className="flex items-center justify-between rounded-lg border border-border p-3 bg-background/40">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{selectedOrder.buyer_name}</p>
                  {selectedOrder.buyer_phone && (
                    <p className="text-sm text-muted-foreground">{selectedOrder.buyer_phone}</p>
                  )}
                </div>
                {whatsAppLinkFor(selectedOrder) && (
                  <Button asChild size="sm" className="bg-success hover:bg-success/90 text-success-foreground flex-shrink-0">
                    <a href={whatsAppLinkFor(selectedOrder)!} target="_blank" rel="noopener noreferrer">
                      <MessageCircle className="w-4 h-4 mr-1.5" /> WhatsApp
                    </a>
                  </Button>
                )}
              </div>

              {(() => {
                const ship = shippingByOrder[selectedOrder.order_id];
                if (!ship) return null;
                const trackUrl = ship.delhivery_awb
                  ? `https://www.delhivery.com/track-v2/package/${ship.delhivery_awb}`
                  : null;
                const trackWa = trackUrl ? trackingWaLinkFor(selectedOrder, ship) : null;
                return (
                  <div className="rounded-lg border border-border p-3 bg-muted/30 space-y-1.5 text-xs">
                    <p className="font-semibold text-foreground flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-secondary" />
                      Shipping Address
                    </p>
                    <p className="text-muted-foreground leading-snug">
                      {ship.recipient_name} · {ship.phone}<br />
                      {ship.address_line1}{ship.address_line2 ? `, ${ship.address_line2}` : ""}<br />
                      {ship.city}, {ship.state} – {ship.pincode}
                    </p>
                    {ship.delhivery_awb && trackUrl ? (
                      <div className="pt-1.5 flex flex-wrap items-center gap-2">
                        <a
                          href={trackUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-bold text-success hover:underline"
                        >
                          <Truck className="w-3.5 h-3.5" /> AWB: {ship.delhivery_awb} <ExternalLink className="w-3 h-3" />
                        </a>
                        {trackWa && (
                          <a
                            href={trackWa}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                          >
                            Send Tracking on WhatsApp
                          </a>
                        )}
                      </div>
                    ) : ship.delhivery_error ? (
                      <p className="text-destructive pt-1">Last Delhivery error: {ship.delhivery_error}</p>
                    ) : null}
                  </div>
                );
              })()}

              <div className="space-y-2">
                {selectedOrder.items.map((item) => (
                  <div key={item.id} className="flex items-center gap-3 p-2 rounded-lg border border-border">
                    {item.photo_url ? (
                      <button
                        type="button"
                        aria-label={`View image for ${item.card_name}`}
                        className="w-14 h-20 flex-shrink-0 rounded overflow-hidden bg-muted flex items-center justify-center ring-offset-background hover:ring-2 hover:ring-primary transition"
                        onClick={() => openOrderMedia(selectedOrder, item.photo_url!)}
                      >
                        <SafeThumb src={item.photo_url} alt={item.card_name} iconClassName="w-5 h-5" />
                      </button>
                    ) : (
                      <div className="w-14 h-20 flex-shrink-0 rounded overflow-hidden bg-muted flex items-center justify-center">
                        <SafeThumb src={null} iconClassName="w-5 h-5" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold truncate">{item.card_name}</p>
                      <p className="text-xs text-muted-foreground">Qty {item.quantity}</p>
                    </div>
                    <p className="font-display font-bold text-primary tabular-nums">
                      {CURRENCY}{Number(item.final_price).toFixed(0)}
                    </p>
                  </div>
                ))}
              </div>
              </div>

              <div className="shrink-0 border-t border-border bg-card px-6 py-4 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="font-semibold">Total</span>
                  <span className="font-display text-xl font-bold text-primary tabular-nums">
                    {CURRENCY}{selectedOrder.total.toFixed(0)}
                  </span>
                </div>
                <DialogFooter className="sm:justify-between gap-2">
                  {!shippingByOrder[selectedOrder.order_id]?.delhivery_awb && (
                    <Button
                      type="button"
                      className="w-full sm:w-auto gradient-gold text-primary-foreground font-bold"
                      onClick={() => openShipDialog(selectedOrder)}
                    >
                      <Truck className="w-4 h-4 mr-1.5" /> Ship with Delhivery
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="destructive"
                    className="w-full sm:w-auto"
                    onClick={() => setCancelTarget(selectedOrder)}
                  >
                    <Trash2 className="w-4 h-4 mr-1.5" /> Cancel Order & Restock
                  </Button>
                </DialogFooter>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!cancelTarget} onOpenChange={(open) => !open && !cancelling && setCancelTarget(null)}>
        <DialogContent className="sm:max-w-md">
          {cancelTarget && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-destructive">
                  <AlertTriangle className="w-5 h-5" /> Cancel order & restock?
                </DialogTitle>
                <DialogDescription>
                  This will remove {cancelTarget.buyer_name}'s order ({CURRENCY}{cancelTarget.total.toFixed(0)}) from Sales History and return its items to stock. This cannot be undone.
                </DialogDescription>
              </DialogHeader>

              <ul className="space-y-1.5 max-h-56 overflow-y-auto py-1 text-sm">
                {cancelTarget.items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/40 px-2.5 py-1.5">
                    <span className="truncate">{item.card_name}</span>
                    <span className="shrink-0 text-xs font-semibold tabular-nums">
                      {item.original_card_id ? (
                        <span className="text-success">+{item.quantity} restock</span>
                      ) : (
                        <span className="text-muted-foreground">listing deleted</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>

              <DialogFooter className="gap-2">
                <Button type="button" variant="outline" onClick={() => setCancelTarget(null)} disabled={cancelling}>
                  Keep Order
                </Button>
                <Button type="button" variant="destructive" onClick={handleConfirmCancelOrder} disabled={cancelling}>
                  {cancelling ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Trash2 className="w-4 h-4 mr-1.5" />}
                  Confirm Cancel & Restock
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!shipTarget} onOpenChange={(open) => !open && !shippingBusy && setShipTarget(null)}>
        <DialogContent className="sm:max-w-md max-h-[88vh] flex flex-col gap-0 p-0 overflow-hidden">
          {shipTarget && (
            <>
              <DialogHeader className="p-5 pb-3 shrink-0">
                <DialogTitle className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-primary" /> Ship with Delhivery
                </DialogTitle>
                <DialogDescription>
                  Creates a Prepaid {shipMode === "E" ? "Express (Air)" : "Surface"} shipment from YANKS TCG B2C (248006) for {CURRENCY}{shipTarget.total.toFixed(0)}. Only book after payment is confirmed!
                </DialogDescription>
              </DialogHeader>
              <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <Label className="text-xs">Recipient Name *</Label>
                    <Input value={shipName} onChange={(e) => setShipName(e.target.value)} className="h-9" />
                  </div>
                  <div>
                    <Label className="text-xs">Phone *</Label>
                    <Input value={shipPhone} onChange={(e) => setShipPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" className="h-9" />
                  </div>
                </div>
                <div>
                  <Label className="text-xs">Street Address *</Label>
                  <Input value={shipLine1} onChange={(e) => setShipLine1(e.target.value)} placeholder="House / Flat / Street" className="h-9" />
                </div>
                <div>
                  <Label className="text-xs">Area / Landmark</Label>
                  <Input value={shipLine2} onChange={(e) => setShipLine2(e.target.value)} className="h-9" />
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <Label className="text-xs">Pincode *</Label>
                    <Input value={shipPin} onChange={(e) => setShipPin(e.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" maxLength={6} className="h-9 tabular-nums" />
                  </div>
                  <div>
                    <Label className="text-xs">City *</Label>
                    <Input value={shipCity} onChange={(e) => setShipCity(e.target.value)} className="h-9" />
                  </div>
                  <div>
                    <Label className="text-xs">State *</Label>
                    <Input value={shipState} onChange={(e) => setShipState(e.target.value)} className="h-9" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <Label className="text-xs">Box Size</Label>
                    <Select
                      value={shipBoxKey}
                      onValueChange={(v) => {
                        setShipBoxKey(v);
                        const p = BOX_PRESETS.find((b) => b.key === v);
                        if (p) setShipWeight(String(p.weight));
                      }}
                    >
                      <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {BOX_PRESETS.map((b) => (
                          <SelectItem key={b.key} value={b.key}>{b.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-xs">Weight (grams)</Label>
                    <Input type="number" inputMode="numeric" value={shipWeight} onChange={(e) => setShipWeight(e.target.value)} className="h-9 tabular-nums" />
                  </div>
                </div>
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs">Delivery Speed (Delhivery Rate)</Label>
                    {shipQuoteLoading && (
                      <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                        <Loader2 className="w-3 h-3 animate-spin" /> Checking rates…
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setShipMode("S")}
                      className={`rounded-lg border p-2.5 text-left transition ${
                        shipMode === "S"
                          ? "border-primary bg-primary/10 ring-1 ring-primary"
                          : "border-border bg-background/40 hover:border-primary/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold">Surface</span>
                        <span className="text-sm font-black text-primary tabular-nums">
                          {surfaceQuote !== null ? `${CURRENCY}${surfaceQuote}` : shipQuoteLoading ? "…" : "—"}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">Standard road</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShipMode("E")}
                      className={`rounded-lg border p-2.5 text-left transition ${
                        shipMode === "E"
                          ? "border-primary bg-primary/10 ring-1 ring-primary"
                          : "border-border bg-background/40 hover:border-primary/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold">Express</span>
                        <span className="text-sm font-black text-primary tabular-nums">
                          {expressQuote !== null ? `${CURRENCY}${expressQuote}` : shipQuoteLoading ? "…" : "—"}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">Faster air</p>
                    </button>
                  </div>
                  {shipQuoteError && (
                    <p className="text-[11px] text-destructive">{shipQuoteError}</p>
                  )}
                  <p className="text-[10px] text-muted-foreground">
                    Live Delhivery wallet rate (excl. packing cost).
                  </p>
                </div>
              </div>
              <DialogFooter className="shrink-0 border-t border-border p-4 bg-card gap-2">
                <Button type="button" variant="outline" onClick={() => setShipTarget(null)} disabled={shippingBusy}>
                  Cancel
                </Button>
                <Button type="button" onClick={handleCreateShipment} disabled={shippingBusy} className="gradient-gold text-primary-foreground font-bold">
                  {shippingBusy ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Truck className="w-4 h-4 mr-1.5" />}
                  Create AWB · {shipMode === "E" ? "Express" : "Surface"}
                  {(shipMode === "E" ? expressQuote : surfaceQuote) !== null
                    ? ` (${CURRENCY}${shipMode === "E" ? expressQuote : surfaceQuote})`
                    : ""}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <MediaCarouselDialog
        open={!!lightbox}
        onOpenChange={(open) => !open && setLightbox(null)}
        mediaUrls={lightbox?.urls ?? []}
        initialIndex={lightbox?.index ?? 0}
      />
    </>
  );
}
