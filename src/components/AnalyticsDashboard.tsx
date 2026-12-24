import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Eye, Users, Clock, CalendarDays, Smartphone, Chrome, MonitorSmartphone, Link2, FileText, Mail, Package, Download, Activity, MousePointerClick, ShoppingBag, MapPin, Search, ShieldCheck } from "lucide-react";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { AreaChart, Area, XAxis, YAxis, CartesianGrid } from "recharts";
import { format } from "date-fns";
import { buildWhatsAppLink } from "@/lib/utils";
import { downloadCsv } from "@/lib/csv";
import { SELLER_NAME } from "@/config";
import { Button } from "@/components/ui/button";
import { NotifyOptInsDialog } from "@/components/NotifyOptInsDialog";

interface NotifySummary {
  total_opt_ins: number;
  unique_users: number;
  unique_items: number;
  opt_ins_today: number;
}

interface NotifyByItem {
  card_id: string;
  card_name: string;
  total_opt_ins: number;
  unique_users: number;
}

interface NotifyOptInRow {
  id: string;
  card_id: string;
  card_name: string;
  buyer_name: string | null;
  buyer_email: string | null;
  buyer_phone: string | null;
  channel: string;
  source: string;
  notified_at: string | null;
  created_at: string;
}

interface Overview {
  total_visits: number;
  unique_visitors: number;
  avg_duration_seconds: number;
  visits_today: number;
  visits_last_7_days: number;
}

interface Row {
  label: string;
  visits: number;
}

interface FilteredCounts {
  bot_visits: number;
  admin_visits: number;
}

interface EventSummaryRow {
  event_name: string;
  events: number;
  unique_visitors: number;
}

interface TopViewedItemRow {
  card_id: string;
  card_name: string;
  views: number;
  claim_clicks: number;
  notify_opens: number;
}

interface TopSearchRow {
  query: string;
  searches: number;
}

interface RecentEventRow {
  id: string;
  event_name: string;
  path: string | null;
  card_id: string | null;
  card_name: string | null;
  metadata: Record<string, unknown> | null;
  visitor_id: string;
  created_at: string;
}

const EVENT_LABELS: Record<string, string> = {
  page_view: "Page view",
  item_view: "Viewed item",
  claim_click: "Claim / Pre-Order click",
  cart_open: "Opened cart",
  pincode_quote: "Checked pincode",
  checkout_click: "Clicked checkout",
  notify_open: "Opened Notify Me",
  notify_submit: "Subscribed to alert",
  search: "Searched",
  filter_change: "Changed filter",
  address_open: "Opened Addresses",
  share_click: "Shared item",
};

function describeEvent(e: RecentEventRow): string {
  const m = e.metadata ?? {};
  switch (e.event_name) {
    case "page_view":
      return `Visited ${e.path || "/"}`;
    case "item_view":
      return `Viewed ${e.card_name || "item"}`;
    case "claim_click":
      return `${m.preorder ? "Pre-Order Now" : "Claim"} on ${e.card_name || "item"}${m.qty ? ` (×${m.qty})` : ""}`;
    case "cart_open":
      return `Opened cart${m.items ? ` (${m.items} item${m.items === 1 ? "" : "s"})` : ""}`;
    case "pincode_quote":
      return `Checked pincode ${m.pincode || ""}${m.shipping_fee != null ? ` (₹${m.shipping_fee})` : ""}`.trim();
    case "checkout_click":
      return `Checkout via WhatsApp${m.total != null ? ` (₹${Math.round(Number(m.total))})` : ""}${m.pincode ? ` · ${m.pincode}` : ""}`;
    case "notify_open":
      return `Opened Notify Me on ${e.card_name || "item"}`;
    case "notify_submit":
      return `Subscribed for ${e.card_name || "item"}`;
    case "search":
      return `Searched "${m.query || ""}"`;
    case "address_open":
      return "Opened saved addresses";
    case "share_click":
      return `Shared ${e.card_name || "item"}`;
    default:
      return EVENT_LABELS[e.event_name] || e.event_name;
  }
}

const DAY_OPTIONS = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
] as const;

function formatCompact(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1_000) return (n / 1_000).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
}

function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
}

function StatTile({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <Card className="gradient-card-bg border-border">
      <CardContent className="p-4">
        <div className="flex items-center gap-1.5 text-muted-foreground text-xs mb-1.5">
          {icon}
          <span>{label}</span>
        </div>
        <p className="text-2xl font-black tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}

function BreakdownCard({ title, icon, rows, emptyLabel }: { title: string; icon: React.ReactNode; rows: Row[]; emptyLabel: string }) {
  const max = Math.max(...rows.map((r) => r.visits), 1);
  return (
    <Card className="gradient-card-bg border-border">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          {icon} {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{emptyLabel}</p>
        ) : (
          rows.map((r) => (
            <div key={r.label} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{r.label}</span>
                <span className="font-semibold tabular-nums shrink-0">{r.visits}</span>
              </div>
              <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                <div className="h-full rounded-full bg-primary" style={{ width: `${(r.visits / max) * 100}%` }} />
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}

const chartConfig: ChartConfig = {
  visits: { label: "Visits", color: "hsl(var(--primary))" },
};

export function AnalyticsDashboard() {
  const [days, setDays] = useState("30");
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [deviceRows, setDeviceRows] = useState<Row[]>([]);
  const [browserRows, setBrowserRows] = useState<Row[]>([]);
  const [osRows, setOsRows] = useState<Row[]>([]);
  const [pageRows, setPageRows] = useState<Row[]>([]);
  const [referrerRows, setReferrerRows] = useState<Row[]>([]);
  const [dailyRows, setDailyRows] = useState<{ visit_date: string; visits: number }[]>([]);
  const [notifySummary, setNotifySummary] = useState<NotifySummary | null>(null);
  const [notifyByItem, setNotifyByItem] = useState<NotifyByItem[]>([]);
  const [recentOptIns, setRecentOptIns] = useState<NotifyOptInRow[]>([]);
  const [selectedNotifyCardId, setSelectedNotifyCardId] = useState<string | null>(null);
  const [bulkNotifyTarget, setBulkNotifyTarget] = useState<{ cardId: string; cardName: string } | null>(null);
  const [filteredCounts, setFilteredCounts] = useState<FilteredCounts>({ bot_visits: 0, admin_visits: 0 });
  const [eventSummary, setEventSummary] = useState<EventSummaryRow[]>([]);
  const [topViewedItems, setTopViewedItems] = useState<TopViewedItemRow[]>([]);
  const [topSearches, setTopSearches] = useState<TopSearchRow[]>([]);
  const [recentEvents, setRecentEvents] = useState<RecentEventRow[]>([]);

  useEffect(() => {
    let mounted = true;
    const _days = Number(days);

    const load = async () => {
      setLoading(true);
      const [ov, dev, br, os, daily, pages, refs, nSum, nItem, nRecent, fCounts, eSum, tItems, tSearch, rEvents] = await Promise.all([
        supabase.rpc("get_visitor_overview", { _days }),
        supabase.rpc("get_device_breakdown", { _days }),
        supabase.rpc("get_browser_breakdown", { _days }),
        supabase.rpc("get_os_breakdown", { _days }),
        supabase.rpc("get_daily_visits", { _days }),
        supabase.rpc("get_top_entry_pages", { _days }),
        supabase.rpc("get_referrer_breakdown", { _days }),
        supabase.rpc("get_notify_opt_in_summary", { _days }),
        supabase.rpc("get_notify_opt_in_by_item", { _days }),
        supabase.rpc("get_recent_notify_opt_ins", { _days, _limit: 50 }),
        (supabase as any).rpc("get_filtered_visit_counts", { _days }),
        (supabase as any).rpc("get_event_summary", { _days }),
        (supabase as any).rpc("get_top_viewed_items", { _days, _limit: 10 }),
        (supabase as any).rpc("get_top_searches", { _days, _limit: 10 }),
        (supabase as any).rpc("get_recent_events", { _days, _limit: 50 }),
      ]);
      if (!mounted) return;

      if (ov.error) console.error("Error fetching visitor overview:", ov.error);
      else if (ov.data?.[0]) setOverview(ov.data[0]);

      if (dev.data) setDeviceRows(dev.data.map((d: { device_type: string; visits: number }) => ({ label: d.device_type, visits: d.visits })));
      if (br.data) setBrowserRows(br.data.map((d: { browser: string; visits: number }) => ({ label: d.browser, visits: d.visits })));
      if (os.data) setOsRows(os.data.map((d: { os: string; visits: number }) => ({ label: d.os, visits: d.visits })));
      if (pages.data) setPageRows(pages.data.map((d: { entry_path: string; visits: number }) => ({ label: d.entry_path, visits: d.visits })));
      if (refs.data) setReferrerRows(refs.data.map((d: { referrer: string; visits: number }) => ({ label: d.referrer, visits: d.visits })));
      if (daily.data) setDailyRows(daily.data);

      if (nSum.error) console.error("Error fetching notify opt-in summary:", nSum.error);
      else if (nSum.data?.[0]) setNotifySummary(nSum.data[0]);
      if (nItem.error) console.error("Error fetching notify opt-ins by item:", nItem.error);
      else if (nItem.data) setNotifyByItem(nItem.data);
      if (nRecent.error) console.error("Error fetching recent notify opt-ins:", nRecent.error);
      else if (nRecent.data) setRecentOptIns(nRecent.data);

      if (fCounts.data?.[0]) setFilteredCounts(fCounts.data[0]);
      if (eSum.data) setEventSummary(eSum.data as EventSummaryRow[]);
      if (tItems.data) setTopViewedItems(tItems.data as TopViewedItemRow[]);
      if (tSearch.data) setTopSearches(tSearch.data as TopSearchRow[]);
      if (rEvents.data) setRecentEvents(rEvents.data as RecentEventRow[]);

      setLoading(false);
    };

    load();
    return () => {
      mounted = false;
    };
  }, [days]);

  if (loading && !overview) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">Site Statistics</h2>
          <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
            <ShieldCheck className="w-3.5 h-3.5 text-success shrink-0" />
            Real storefront visitors only
            {(filteredCounts.bot_visits > 0 || filteredCounts.admin_visits > 0) && (
              <span>
                · filtered {filteredCounts.bot_visits} bot{filteredCounts.bot_visits === 1 ? "" : "s"} &amp; {filteredCounts.admin_visits} admin visit{filteredCounts.admin_visits === 1 ? "" : "s"}
              </span>
            )}
          </p>
        </div>
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {DAY_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatTile label="Total visits" value={formatCompact(overview?.total_visits ?? 0)} icon={<Eye className="w-3.5 h-3.5" />} />
        <StatTile label="Unique visitors" value={formatCompact(overview?.unique_visitors ?? 0)} icon={<Users className="w-3.5 h-3.5" />} />
        <StatTile label="Avg. time on site" value={formatDuration(overview?.avg_duration_seconds ?? 0)} icon={<Clock className="w-3.5 h-3.5" />} />
        <StatTile label="Visits today" value={formatCompact(overview?.visits_today ?? 0)} icon={<CalendarDays className="w-3.5 h-3.5" />} />
        <StatTile label="Visits (7d)" value={formatCompact(overview?.visits_last_7_days ?? 0)} icon={<CalendarDays className="w-3.5 h-3.5" />} />
      </div>

      <Card className="gradient-card-bg border-border">
        <CardHeader>
          <CardTitle className="text-base">Visits over time</CardTitle>
        </CardHeader>
        <CardContent>
          {dailyRows.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-12">No visit data yet.</p>
          ) : (
            <ChartContainer config={chartConfig} className="aspect-auto h-56 w-full">
              <AreaChart data={dailyRows} margin={{ left: -12, right: 8, top: 8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeOpacity={0.6} />
                <XAxis
                  dataKey="visit_date"
                  tickFormatter={(v: string) => format(new Date(v), "MMM d")}
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={24}
                />
                <YAxis tickLine={false} axisLine={false} tickMargin={4} allowDecimals={false} width={44} />
                <ChartTooltip
                  cursor={{ stroke: "hsl(var(--border))", strokeWidth: 1 }}
                  content={<ChartTooltipContent labelFormatter={(v) => format(new Date(v as string), "MMM d, yyyy")} />}
                />
                <Area type="monotone" dataKey="visits" stroke="hsl(var(--primary))" strokeWidth={2} fill="hsl(var(--primary))" fillOpacity={0.12} />
              </AreaChart>
            </ChartContainer>
          )}
        </CardContent>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        <BreakdownCard title="Device Type" icon={<MonitorSmartphone className="w-4 h-4 text-primary" />} rows={deviceRows} emptyLabel="No device data yet." />
        <BreakdownCard title="Browser" icon={<Chrome className="w-4 h-4 text-primary" />} rows={browserRows} emptyLabel="No browser data yet." />
        <BreakdownCard title="Operating System" icon={<Smartphone className="w-4 h-4 text-primary" />} rows={osRows} emptyLabel="No OS data yet." />
        <BreakdownCard title="Referral Source" icon={<Link2 className="w-4 h-4 text-primary" />} rows={referrerRows} emptyLabel="No referrer data yet." />
        <BreakdownCard title="Top Entry Pages" icon={<FileText className="w-4 h-4 text-primary" />} rows={pageRows} emptyLabel="No page data yet." />
      </div>

      {/* Shopper Interactions */}
      <div className="space-y-4 pt-2 border-t border-border">
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-secondary" />
            <h2 className="text-lg font-bold">Shopper Interactions</h2>
          </div>
          <span className="text-xs text-muted-foreground">Live event tracking (bots &amp; /admin excluded)</span>
        </div>

        {(() => {
          const countFor = (name: string) =>
            Number(eventSummary.find((r) => r.event_name === name)?.events ?? 0);
          return (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <StatTile label="Item views" value={formatCompact(countFor("item_view"))} icon={<Eye className="w-3.5 h-3.5 text-secondary" />} />
              <StatTile label="Claim / Pre-Order clicks" value={formatCompact(countFor("claim_click"))} icon={<MousePointerClick className="w-3.5 h-3.5 text-secondary" />} />
              <StatTile label="Cart opens" value={formatCompact(countFor("cart_open"))} icon={<ShoppingBag className="w-3.5 h-3.5 text-secondary" />} />
              <StatTile label="Pincode checks" value={formatCompact(countFor("pincode_quote"))} icon={<MapPin className="w-3.5 h-3.5 text-secondary" />} />
            </div>
          );
        })()}

        <div className="grid lg:grid-cols-2 gap-4">
          <Card className="gradient-card-bg border-border">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Eye className="w-4 h-4 text-secondary" /> Most Viewed &amp; Clicked Items
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {topViewedItems.length === 0 ? (
                <p className="text-sm text-muted-foreground">No item interactions recorded yet.</p>
              ) : (
                topViewedItems.map((item, idx) => (
                  <div key={item.card_id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/40 p-2.5 text-sm">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="shrink-0 w-5 text-xs font-bold text-muted-foreground tabular-nums">#{idx + 1}</span>
                      <a
                        href={`/item/${item.card_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold truncate hover:text-primary hover:underline"
                      >
                        {item.card_name}
                      </a>
                    </div>
                    <div className="shrink-0 text-xs text-muted-foreground tabular-nums flex items-center gap-2">
                      <span><strong className="text-foreground">{item.views}</strong> view{Number(item.views) === 1 ? "" : "s"}</span>
                      {Number(item.claim_clicks) > 0 && (
                        <span>· <strong className="text-primary">{item.claim_clicks}</strong> click{Number(item.claim_clicks) === 1 ? "" : "s"}</span>
                      )}
                      {Number(item.notify_opens) > 0 && (
                        <span>· <strong className="text-amber-300">{item.notify_opens}</strong> alert{Number(item.notify_opens) === 1 ? "" : "s"}</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="gradient-card-bg border-border">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Search className="w-4 h-4 text-secondary" /> Top Searches
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {topSearches.length === 0 ? (
                <p className="text-sm text-muted-foreground">No searches recorded yet.</p>
              ) : (
                topSearches.map((s) => (
                  <div key={s.query} className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate font-medium">&ldquo;{s.query}&rdquo;</span>
                    <span className="font-semibold tabular-nums shrink-0">{s.searches}</span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="gradient-card-bg border-border">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="w-4 h-4 text-secondary" /> Recent Activity Feed
            </CardTitle>
          </CardHeader>
          <CardContent>
            {recentEvents.length === 0 ? (
              <p className="text-sm text-muted-foreground">Events will appear here as shoppers browse and interact.</p>
            ) : (
              <ul className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {recentEvents.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-background/40 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate">{describeEvent(e)}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                      {format(new Date(e.created_at), "MMM d, h:mm a")} · {e.visitor_id.slice(0, 6)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Coming Soon WhatsApp Notification Opt-Ins */}
      <div className="space-y-4 pt-2 border-t border-border">
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <div className="flex items-center gap-2">
            <Mail className="w-5 h-5 text-amber-400" />
            <h2 className="text-lg font-bold">Coming Soon Email Alerts</h2>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={recentOptIns.filter((r) => Boolean(r.buyer_email)).length === 0}
            onClick={() =>
              downloadCsv(
                `yanks-tcg-email-alerts-${days}d.csv`,
                ["Product", "Name", "Email", "Source", "Sent At", "Created At"],
                recentOptIns
                  .filter((r) => Boolean(r.buyer_email))
                  .map((r) => [
                    r.card_name,
                    r.buyer_name ?? "",
                    r.buyer_email ?? "",
                    r.source,
                    r.notified_at ?? "",
                    r.created_at,
                  ])
              )
            }
          >
            <Download className="w-3.5 h-3.5 mr-1.5" /> Export CSV
          </Button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatTile label="Total alerts" value={formatCompact(notifySummary?.total_opt_ins ?? 0)} icon={<Mail className="w-3.5 h-3.5 text-amber-400" />} />
          <StatTile label="Unique emails" value={formatCompact(notifySummary?.unique_users ?? 0)} icon={<Users className="w-3.5 h-3.5 text-amber-400" />} />
          <StatTile label="Items tracked" value={formatCompact(notifySummary?.unique_items ?? 0)} icon={<Package className="w-3.5 h-3.5 text-amber-400" />} />
          <StatTile label="Alerts today" value={formatCompact(notifySummary?.opt_ins_today ?? 0)} icon={<CalendarDays className="w-3.5 h-3.5 text-amber-400" />} />
        </div>

        <div className="grid lg:grid-cols-2 gap-4">
          <Card className="gradient-card-bg border-border">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Mail className="w-4 h-4 text-amber-400" /> Email Alerts by Product (Highest First)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {notifyByItem.length === 0 ? (
                <p className="text-sm text-muted-foreground">No email alerts yet.</p>
              ) : (
                (() => {
                  const maxOptIns = Math.max(...notifyByItem.map((i) => Number(i.total_opt_ins)), 1);
                  return notifyByItem.map((item, idx) => {
                    const count = Number(item.total_opt_ins);
                    const unique = Number(item.unique_users);
                    const active = selectedNotifyCardId === item.card_id;
                    return (
                      <div
                        key={item.card_id}
                        className={`w-full rounded-lg border p-2.5 space-y-1.5 transition ${
                          active
                            ? "border-amber-400/70 bg-amber-500/10"
                            : "border-border bg-background/40 hover:border-amber-400/40"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <button
                            type="button"
                            onClick={() => setSelectedNotifyCardId(active ? null : item.card_id)}
                            className="flex items-center gap-2 min-w-0 flex-1 text-left"
                          >
                            <span className="shrink-0 w-6 text-xs font-bold text-muted-foreground tabular-nums">
                              #{idx + 1}
                            </span>
                            <span className="font-semibold truncate">{item.card_name}</span>
                          </button>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-right tabular-nums">
                              <span className="font-bold text-amber-300">{count}</span>
                              <span className="text-xs text-muted-foreground ml-1">
                                alert{count === 1 ? "" : "s"} · {unique} unique
                              </span>
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs border-amber-500/40 text-amber-300 hover:bg-amber-500/15 hover:text-amber-200"
                              onClick={() => setBulkNotifyTarget({ cardId: item.card_id, cardName: item.card_name })}
                            >
                              <Mail className="w-3 h-3 mr-1" /> Emails
                            </Button>
                          </div>
                        </div>
                        <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                          <div className="h-full rounded-full bg-amber-400" style={{ width: `${(count / maxOptIns) * 100}%` }} />
                        </div>
                      </div>
                    );
                  });
                })()
              )}
            </CardContent>
          </Card>

          <Card className="gradient-card-bg border-border">
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
              <CardTitle className="flex items-center gap-2 text-base">
                <Mail className="w-4 h-4 text-amber-400" /> Recent Email Subscribers
              </CardTitle>
              {selectedNotifyCardId && (
                <button
                  type="button"
                  onClick={() => setSelectedNotifyCardId(null)}
                  className="text-xs font-semibold text-amber-400 hover:underline"
                >
                  Show all
                </button>
              )}
            </CardHeader>
            <CardContent>
              {(() => {
                const emailRows = recentOptIns.filter((r) => Boolean(r.buyer_email));
                const filtered = selectedNotifyCardId
                  ? emailRows.filter((r) => r.card_id === selectedNotifyCardId)
                  : emailRows;
                if (filtered.length === 0) {
                  return <p className="text-sm text-muted-foreground">No email subscribers in this range yet.</p>;
                }
                return (
                  <ul className="space-y-2 max-h-80 overflow-y-auto pr-1">
                    {filtered.map((row) => (
                      <li key={row.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/40 p-2.5 text-sm">
                        <div className="min-w-0">
                          <p className="font-semibold truncate">
                            {row.buyer_name || "Trainer"}
                            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                              {row.buyer_email}
                            </span>
                          </p>
                          <a
                            href={`/item/${row.card_id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-primary hover:underline truncate block"
                          >
                            {row.card_name}
                          </a>
                          <p className="text-[11px] text-muted-foreground">
                            {format(new Date(row.created_at), "MMM d, h:mm a")} · {row.source === "detail_page" ? "Detail page" : "Card"}{row.notified_at ? " · Sent" : " · Pending"}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </CardContent>
          </Card>
        </div>
      </div>

      {bulkNotifyTarget && (
        <NotifyOptInsDialog
          open={Boolean(bulkNotifyTarget)}
          onOpenChange={(open) => {
            if (!open) setBulkNotifyTarget(null);
          }}
          cardId={bulkNotifyTarget.cardId}
          cardName={bulkNotifyTarget.cardName}
        />
      )}
    </div>
  );
}
