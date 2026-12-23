// Supabase Edge Function: get-shipping-quote
//
// Calls Delhivery One's live rate calculator API using the server-side
// DELHIVERY_API_TOKEN secret so credentials never touch the browser.
//
// Secrets:
//   DELHIVERY_API_TOKEN  (required)
//   DELHIVERY_ORIGIN_PIN (optional, defaults to "248006")

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const quoteCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const token = Deno.env.get("DELHIVERY_API_TOKEN")?.trim();
  if (!token) {
    return jsonResponse(
      { error: "DELHIVERY_API_TOKEN secret is not configured." },
      503
    );
  }

  const originPin = (Deno.env.get("DELHIVERY_ORIGIN_PIN") || "248006").trim();

  let body: { dest_pin?: string; weight_grams?: number; mode?: string };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }

  const destPin = String(body.dest_pin ?? "").trim();
  if (!/^[1-9][0-9]{5}$/.test(destPin)) {
    return jsonResponse({ error: "Please enter a valid 6-digit Indian pincode." }, 400);
  }

  const rawWeight = Number(body.weight_grams ?? 500);
  const weightGrams = Number.isFinite(rawWeight)
    ? Math.max(100, Math.min(25000, Math.round(rawWeight)))
    : 500;

  const mode = body.mode === "E" ? "E" : "S";
  const cacheKey = `${originPin}:${destPin}:${weightGrams}:${mode}`;
  const cached = quoteCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return jsonResponse({ ...cached.payload, cached: true });
  }

  const url = new URL("https://track.delhivery.com/api/kinko/v1/invoice/charges/.json");
  url.searchParams.set("md", mode);
  url.searchParams.set("cgm", String(weightGrams));
  url.searchParams.set("o_pin", originPin);
  url.searchParams.set("d_pin", destPin);
  url.searchParams.set("ss", "Delivered");

  try {
    const res = await fetch(url.toString(), {
      method: "GET",
      headers: {
        Authorization: `Token ${token}`,
        Accept: "application/json",
      },
    });

    if (!res.ok) {
      const errText = await res.text();
      return jsonResponse(
        { error: `Delhivery returned HTTP ${res.status}`, detail: errText.slice(0, 160) },
        502
      );
    }

    const data = await res.json();
    const row = Array.isArray(data) ? data[0] : data;
    const totalAmount = Number(row?.total_amount);

    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      return jsonResponse(
        { error: "Unable to calculate shipping for this pincode." },
        502
      );
    }

    const payload = {
      shipping_fee: Math.ceil(totalAmount),
      exact_total: Number(totalAmount.toFixed(2)),
      gross_amount: Number(row?.gross_amount ?? 0),
      zone: typeof row?.zone === "string" ? row.zone : null,
      charged_weight: Number(row?.charged_weight ?? weightGrams),
      mode,
      origin_pin: originPin,
      dest_pin: destPin,
      estimated: true,
    };

    if (quoteCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = quoteCache.keys().next().value;
      if (oldestKey) quoteCache.delete(oldestKey);
    }
    quoteCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });

    return jsonResponse(payload);
  } catch (err) {
    return jsonResponse(
      { error: "Failed to contact Delhivery.", detail: err instanceof Error ? err.message : String(err) },
      502
    );
  }
});
