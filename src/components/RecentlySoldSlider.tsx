import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Flame, CheckCircle2, Sparkles } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { formatInr } from "@/lib/inventory";
import { cn } from "@/lib/utils";

interface SoldItem {
  card_name: string;
  photo_url: string | null;
  final_price: number;
  quantity: number;
  sold_at: string;
  original_card_id: string | null;
  buyer_first_name: string | null;
}

export function RecentlySoldSlider({ className }: { className?: string }) {
  const [items, setItems] = useState<SoldItem[]>([]);

  useEffect(() => {
    let active = true;
    (supabase as any)
      .rpc("get_recent_sold_items", { _limit: 12 })
      .then(({ data, error }: { data: SoldItem[] | null; error: unknown }) => {
        if (!active || error || !Array.isArray(data)) return;
        setItems(data);
      });
    return () => {
      active = false;
    };
  }, []);

  if (items.length === 0) return null;

  // Duplicate list for seamless infinite horizontal scrolling.
  const loopItems = items.length >= 3 ? [...items, ...items] : items;
  const shouldScroll = items.length >= 3;

  return (
    <section className={cn("space-y-3", className)} aria-label="Recently sold items">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Flame className="w-5 h-5 text-primary shrink-0" />
          <h2 className="text-lg font-bold">Recently Sold</h2>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success/15 border border-success/30 text-[11px] font-semibold text-success">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          Verified orders
        </span>
      </div>

      <div className={cn("sold-marquee-wrapper relative overflow-hidden rounded-2xl border border-border/70 bg-card/40 py-3", !shouldScroll && "overflow-x-auto px-3")}>
        {shouldScroll && (
          <>
            <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 bg-gradient-to-r from-background to-transparent" />
            <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 bg-gradient-to-l from-background to-transparent" />
          </>
        )}
        <div className={cn(shouldScroll ? "sold-marquee-track gap-3 px-3" : "flex gap-3")}>
          {loopItems.map((item, idx) => {
            const relTime = (() => {
              try {
                return formatDistanceToNowStrict(new Date(item.sold_at), { addSuffix: true });
              } catch {
                return "recently";
              }
            })();
            const cardInner = (
              <div className="flex items-center gap-2.5 w-[248px] sm:w-[264px] shrink-0 rounded-xl border border-border bg-card/90 p-2.5 hover:border-primary/40 transition-colors">
                <div className="relative w-12 h-14 shrink-0 rounded-lg overflow-hidden bg-muted flex items-center justify-center">
                  {item.photo_url ? (
                    <img
                      src={item.photo_url}
                      alt={item.card_name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Sparkles className="w-4 h-4 text-muted-foreground" />
                  )}
                  <span className="absolute bottom-0 inset-x-0 bg-destructive/90 text-[8px] font-black uppercase tracking-wider text-white text-center py-[1px]">
                    Sold
                  </span>
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-xs font-bold leading-snug line-clamp-2 text-foreground">
                    {item.card_name}
                    {item.quantity > 1 ? ` ×${item.quantity}` : ""}
                  </p>
                  <p className="text-xs font-black text-primary tabular-nums">
                    {formatInr(item.final_price)}
                  </p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {item.buyer_first_name ? `${item.buyer_first_name} · ` : ""}
                    {relTime}
                  </p>
                </div>
              </div>
            );

            return item.original_card_id ? (
              <Link
                key={`${item.original_card_id}-${idx}`}
                to={`/item/${item.original_card_id}`}
                className="block"
              >
                {cardInner}
              </Link>
            ) : (
              <div key={`${item.card_name}-${idx}`}>{cardInner}</div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
