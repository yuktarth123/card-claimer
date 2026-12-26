// Supabase Edge Function: cleanup-ended-auction-videos
//
// Automatically deletes MP4 videos from Supabase Storage (`card-videos` bucket)
// for auctions that have ended, been cancelled, or passed their end_time.
// Called by:
//   1. DB trigger `trg_cleanup_ended_auction_video` on auction_items status change
//   2. Hourly pg_cron job `cleanup-ended-auction-videos-hourly`
//
// Safety checks:
//   - Requires `x-internal-secret` matching `INTERNAL_WEBHOOK_SECRET`
//   - Never deletes a video still referenced by `public.cards`
//   - Never deletes a video still referenced by any active (non-ended) auction
//   - Only operates on the `card-videos` bucket

const BUCKET = "card-videos";
const MARKER = `/storage/v1/object/public/${BUCKET}/`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function extractVideoPath(url: string | null | undefined): string | null {
  if (!url) return null;
  const idx = url.indexOf(MARKER);
  if (idx === -1) return null;
  const raw = url.slice(idx + MARKER.length).split("?")[0];
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const expectedSecret = (Deno.env.get("INTERNAL_WEBHOOK_SECRET") || "").trim();
  const providedSecret = (req.headers.get("x-internal-secret") || "").trim();
  if (!expectedSecret || providedSecret !== expectedSecret) {
    return json({ error: "Forbidden" }, 403);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "Missing Supabase runtime credentials" }, 500);
  }

  const authHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };

  // Load ended/expired auctions that still have a video_url in card-videos
  const nowIso = encodeURIComponent(new Date().toISOString());
  const auctionsRes = await fetch(
    `${supabaseUrl}/rest/v1/auction_items?select=id,status,end_time,video_url&video_url=not.is.null`,
    { headers: authHeaders }
  );
  if (!auctionsRes.ok) {
    return json({ error: `Failed to fetch auctions: HTTP ${auctionsRes.status}` }, 502);
  }
  const allAuctions = (await auctionsRes.json()) as Array<{
    id: string;
    status: string;
    end_time: string;
    video_url: string | null;
  }>;

  const nowMs = Date.now();
  const endedWithVideo: typeof allAuctions = [];
  const activeVideoPaths = new Set<string>();

  for (const a of allAuctions) {
    const p = extractVideoPath(a.video_url);
    if (!p) continue;
    const isEnded =
      a.status === "ended" ||
      a.status === "cancelled" ||
      new Date(a.end_time).getTime() <= nowMs;
    if (isEnded) endedWithVideo.push(a);
    else activeVideoPaths.add(p);
  }

  if (endedWithVideo.length === 0) {
    return json({ ok: true, deleted: 0, nulled: 0, checkedAt: decodeURIComponent(nowIso) });
  }

  // Protect any video still attached to a storefront listing in public.cards
  const cardsRes = await fetch(
    `${supabaseUrl}/rest/v1/cards?select=video_url&video_url=not.is.null`,
    { headers: authHeaders }
  );
  if (!cardsRes.ok) {
    return json({ error: `Failed to fetch cards: HTTP ${cardsRes.status}` }, 502);
  }
  const cardRows = (await cardsRes.json()) as Array<{ video_url: string | null }>;
  const cardVideoPaths = new Set<string>();
  for (const c of cardRows) {
    const p = extractVideoPath(c.video_url);
    if (p) cardVideoPaths.add(p);
  }

  const pathsToDelete = new Set<string>();
  const auctionIdsToNull: string[] = [];

  for (const a of endedWithVideo) {
    const p = extractVideoPath(a.video_url);
    if (!p) continue;
    auctionIdsToNull.push(a.id);
    if (!activeVideoPaths.has(p) && !cardVideoPaths.has(p)) {
      pathsToDelete.add(p);
    }
  }

  let deletedCount = 0;
  if (pathsToDelete.size > 0) {
    const delRes = await fetch(`${supabaseUrl}/storage/v1/object/${BUCKET}`, {
      method: "DELETE",
      headers: authHeaders,
      body: JSON.stringify({ prefixes: Array.from(pathsToDelete) }),
    });
    if (!delRes.ok) {
      const detail = await delRes.text();
      return json({ error: `Storage delete failed: HTTP ${delRes.status}`, detail: detail.slice(0, 240) }, 502);
    }
    const deleted = await delRes.json();
    deletedCount = Array.isArray(deleted) ? deleted.length : pathsToDelete.size;
  }

  // Clear video_url on the ended auctions so we never retry them
  const idFilter = `(${auctionIdsToNull.map((id) => `"${id}"`).join(",")})`;
  const patchRes = await fetch(
    `${supabaseUrl}/rest/v1/auction_items?id=in.${encodeURIComponent(idFilter)}`,
    {
      method: "PATCH",
      headers: { ...authHeaders, Prefer: "return=minimal" },
      body: JSON.stringify({ video_url: null }),
    }
  );
  if (!patchRes.ok) {
    const detail = await patchRes.text();
    return json({ error: `DB patch failed: HTTP ${patchRes.status}`, detail: detail.slice(0, 240) }, 502);
  }

  return json({
    ok: true,
    deleted: deletedCount,
    nulled: auctionIdsToNull.length,
    skippedProtected: endedWithVideo.length - pathsToDelete.size,
  });
});
