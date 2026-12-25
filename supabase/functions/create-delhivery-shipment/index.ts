// Supabase Edge Function: create-delhivery-shipment
//
// Admin-only endpoint that manifests a paid Yanks TCG order in Delhivery One
// (POST https://track.delhivery.com/api/cmu/create.json), generates a real AWB,
// and saves it back onto public.order_shipping.
//
// Secrets:
//   DELHIVERY_API_TOKEN    (required)
//   DELHIVERY_PICKUP_NAME  (optional, defaults to "YANKS TCG B2C")

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (p: unknown, s = 200) =>
  new Response(JSON.stringify(p), {
    status: s,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const tok = (Deno.env.get("DELHIVERY_API_TOKEN") || "").trim();
  const pickupName = (Deno.env.get("DELHIVERY_PICKUP_NAME") || "YANKS TCG B2C").trim();

  if (!supabaseUrl || !serviceKey || !anonKey) {
    return json({ error: "Supabase credentials not configured." }, 500);
  }
  if (!tok) {
    return json({ error: "DELHIVERY_API_TOKEN secret is not configured." }, 503);
  }

  const authHeader = req.headers.get("authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return json({ error: "Authentication required." }, 401);
  }
  const admRes = await fetch(`${supabaseUrl}/rest/v1/rpc/is_admin`, {
    method: "POST",
    headers: { apikey: anonKey, Authorization: authHeader, "Content-Type": "application/json" },
    body: "{}",
  });
  if (!admRes.ok || (await admRes.json()) !== true) {
    return json({ error: "Admin access required." }, 403);
  }

  let b: Record<string, unknown>;
  try {
    b = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  const orderId = String(b.order_id ?? "").trim();
  const name = String(b.recipient_name ?? "").trim();
  const phone = String(b.phone ?? "").replace(/\D/g, "").slice(-10);
  const add1 = String(b.address_line1 ?? "").trim();
  const add2 = String(b.address_line2 ?? "").trim();
  const city = String(b.city ?? "").trim();
  const state = String(b.state ?? "").trim();
  const pin = String(b.pincode ?? "").replace(/\D/g, "").slice(0, 6);
  const weight = Math.max(100, Math.min(25000, Math.round(Number(b.weight_grams ?? 500))));
  const totalAmount = Math.max(1, Number(b.total_amount ?? 0));
  const qty = Math.max(1, Math.round(Number(b.quantity ?? 1)));
  const desc = String(b.products_desc ?? "Pokemon TCG Collectibles").slice(0, 120);
  const boxL = Number(b.length_cm ?? 25);
  const boxW = Number(b.width_cm ?? 20);
  const boxH = Number(b.height_cm ?? 5);
  const modeCode = String(b.shipping_mode ?? "S").toUpperCase() === "E" ? "E" : "S";
  const delhiveryMode = modeCode === "E" ? "Express" : "Surface";
  const shippingFee = typeof b.shipping_fee === "number" && Number.isFinite(b.shipping_fee) ? b.shipping_fee : null;

  if (!/^[0-9a-f-]{36}$/i.test(orderId)) return json({ error: "Valid order_id is required." }, 400);
  if (!name || !add1 || !city || !state) return json({ error: "Name, address, city, and state are required." }, 400);
  if (phone.length !== 10) return json({ error: "Valid 10-digit phone number is required." }, 400);
  if (!/^[1-9][0-9]{5}$/.test(pin)) return json({ error: "Valid 6-digit pincode is required." }, 400);

  const fullAddress = add2 ? `${add1}, ${add2}` : add1;
  const payload = {
    shipments: [
      {
        name,
        add: fullAddress,
        pin,
        city,
        state,
        country: "India",
        phone,
        order: `YTCG-${orderId.slice(0, 8).toUpperCase()}`,
        payment_mode: "Prepaid",
        products_desc: desc,
        quantity: String(qty),
        total_amount: totalAmount.toFixed(2),
        cod_amount: "0",
        weight: String(weight),
        shipment_length: String(boxL),
        shipment_width: String(boxW),
        shipment_height: String(boxH),
        shipping_mode: delhiveryMode,
        seller_name: "Yanks TCG",
      },
    ],
    pickup_location: { name: pickupName },
  };

  const formBody = "format=json&data=" + encodeURIComponent(JSON.stringify(payload));
  const dlRes = await fetch("https://track.delhivery.com/api/cmu/create.json", {
    method: "POST",
    headers: {
      Authorization: `Token ${tok}`,
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: formBody,
  });

  const dlText = await dlRes.text();
  let dlJson: Record<string, unknown> = {};
  try {
    dlJson = JSON.parse(dlText);
  } catch {
    return json({ error: `Delhivery HTTP ${dlRes.status}`, detail: dlText.slice(0, 220) }, 502);
  }

  const pkgs = Array.isArray(dlJson.packages) ? (dlJson.packages as Record<string, unknown>[]) : [];
  const pkg = pkgs[0];
  const awb = typeof pkg?.waybill === "string" ? pkg.waybill : "";
  const ok = Boolean(dlJson.success) && Boolean(awb) && pkg?.status !== "Fail";

  const adminHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=minimal",
  };

  const errMsg = !ok
    ? String((pkg?.remarks as string[] | undefined)?.join("; ") || dlJson.rmk || dlJson.error || "Delhivery rejected shipment.").slice(0, 300)
    : null;

  await fetch(`${supabaseUrl}/rest/v1/order_shipping`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({
      order_id: orderId,
      recipient_name: name,
      phone,
      address_line1: add1,
      address_line2: add2 || null,
      city,
      state,
      pincode: pin,
      weight_grams: weight,
      shipping_fee: shippingFee,
      delhivery_awb: ok ? awb : null,
      delhivery_status: ok ? "Manifested" : "Failed",
      delhivery_error: errMsg,
      shipped_at: ok ? new Date().toISOString() : null,
    }),
  });

  if (!ok) {
    return json({ ok: false, error: errMsg || "Delhivery shipment failed." }, 502);
  }

  return json({
    ok: true,
    awb,
    shipping_mode: delhiveryMode,
    status: "Manifested",
    tracking_url: `https://www.delhivery.com/track-v2/package/${encodeURIComponent(awb)}`,
  });
});
