import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Database } from "@/integrations/supabase/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Receipt, Search, MessageCircle, PackageCheck, Gavel, Trash2, Loader2, AlertTriangle, Download } from "lucide-react";
import { CURRENCY, SELLER_NAME } from "@/config";
import { buildWhatsAppLink } from "@/lib/utils";
import { downloadCsv } from "@/lib/csv";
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

export function SalesHistory() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [sales, setSales] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [saleFilter, setSaleFilter] = useState(ALL);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [lightbox, setLightbox] = useState<{ urls: string[]; index: number } | null>(null);

  const fetchTransactions = async () => {
    const { data, error } = await supabase
      .from("transactions")
      .select("*")
      .order("transaction_date", { ascending: false })
      .limit(1000);
    if (error) console.error("Error fetching sales history:", error);
    else if (data) setTransactions(data);
    setLoading(false);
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
                <DialogFooter className="sm:justify-end">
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

      <MediaCarouselDialog
        open={!!lightbox}
        onOpenChange={(open) => !open && setLightbox(null)}
        mediaUrls={lightbox?.urls ?? []}
        initialIndex={lightbox?.index ?? 0}
      />
    </>
  );
}
