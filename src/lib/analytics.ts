import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

const VISITOR_ID_KEY = "site_visitor_id";
const VISIT_ID_KEY = "site_visit_id";
const BOT_UA_RE = /headless|bot|crawler|spider/i;

export type AnalyticsEventName =
  | "page_view"
  | "item_view"
  | "claim_click"
  | "cart_open"
  | "pincode_quote"
  | "checkout_click"
  | "notify_open"
  | "notify_submit"
  | "search"
  | "filter_change"
  | "address_open"
  | "share_click";

export interface TrackEventOptions {
  path?: string;
  cardId?: string | null;
  cardName?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}

function getVisitorId(): string | null {
  try {
    let id = localStorage.getItem(VISITOR_ID_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(VISITOR_ID_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

export function isBotOrAdminPath(pathname: string): boolean {
  if (typeof window === "undefined") return true;
  if (pathname.startsWith("/admin")) return true;
  return BOT_UA_RE.test(navigator.userAgent || "");
}

/**
 * Fire-and-forget shopper interaction tracker.
 * Never throws or blocks UI interactions; skips bots and /admin routes.
 */
export function trackEvent(eventName: AnalyticsEventName, options: TrackEventOptions = {}): void {
  if (typeof window === "undefined") return;
  const path = options.path ?? window.location.pathname;
  if (isBotOrAdminPath(path)) return;

  const visitorId = getVisitorId();
  if (!visitorId) return;

  let visitId: string | null = null;
  try {
    visitId = sessionStorage.getItem(VISIT_ID_KEY);
  } catch {
    visitId = null;
  }

  (supabase as any)
    .from("analytics_events")
    .insert({
      visitor_id: visitorId,
      visit_id: visitId,
      event_name: eventName,
      path: path.slice(0, 250),
      card_id: options.cardId ?? null,
      card_name: options.cardName ? options.cardName.slice(0, 250) : null,
      metadata: options.metadata ?? {},
    })
    .then(({ error }: { error: { message?: string } | null }) => {
      if (error && import.meta.env.DEV) {
        console.warn("Analytics event failed:", eventName, error.message);
      }
    });
}

/** Debounced search query tracker (1s delay, ignores queries shorter than 2 chars). */
export function useTrackSearch(query: string): void {
  const lastTrackedRef = useRef<string>("");
  useEffect(() => {
    const trimmed = query.trim().toLowerCase();
    if (trimmed.length < 2 || trimmed === lastTrackedRef.current) return;
    const timer = window.setTimeout(() => {
      lastTrackedRef.current = trimmed;
      trackEvent("search", { metadata: { query: trimmed.slice(0, 80) } });
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [query]);
}
