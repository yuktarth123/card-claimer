// Supabase Edge Function: upload-media
//
// Admin-only endpoint that uploads images to Cloudinary using server-side
// signed uploads (API key & secret never leave Supabase Edge Function Secrets).
//
// Secrets:
//   CLOUDINARY_CLOUD_NAME  (required)
//   CLOUDINARY_API_KEY     (required)
//   CLOUDINARY_API_SECRET  (required)
//
// Accepts multipart/form-data with:
//   file   (File, required, image/*, max 10MB)
//   folder (optional: "card-images" | "prize-images" | "break-images", default "card-images")
//
// Returns:
//   { ok: true, publicUrl: string, publicId: string, bytes: number, width: number, height: number, format: string }

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_FOLDERS = new Set(["card-images", "prize-images", "break-images"]);
const MAX_BYTES = 10 * 1024 * 1024;

const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

async function sha1Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-1", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function optimizeCloudinaryUrl(secureUrl: string): string {
  // Insert f_auto,q_auto,c_limit,w_1000 right after /image/upload/ so every
  // visitor automatically receives compressed WebP/AVIF capped at 1000px.
  const marker = "/image/upload/";
  const idx = secureUrl.indexOf(marker);
  if (idx === -1) return secureUrl;
  const after = secureUrl.slice(idx + marker.length);
  if (after.startsWith("f_auto,")) return secureUrl;
  return `${secureUrl.slice(0, idx + marker.length)}f_auto,q_auto,c_limit,w_1000/${after}`;
}

async function signParams(params: Record<string, string>, apiSecret: string): Promise<string> {
  const sorted = Object.keys(params)
    .filter((k) => params[k] !== "")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return await sha1Hex(`${sorted}${apiSecret}`);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const cloudName = (Deno.env.get("CLOUDINARY_CLOUD_NAME") || "").trim();
  const apiKey = (Deno.env.get("CLOUDINARY_API_KEY") || "").trim();
  const apiSecret = (Deno.env.get("CLOUDINARY_API_SECRET") || "").trim();

  if (!supabaseUrl || !anonKey) {
    return json({ error: "Supabase credentials not configured." }, 500);
  }
  if (!cloudName || !apiKey || !apiSecret) {
    return json({ error: "Cloudinary secrets are not configured." }, 503);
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

  const contentType = req.headers.get("content-type") || "";
  let fileField: File | string | null = null;
  let rawFolder = "card-images";
  let requestedPublicId = "";

  if (contentType.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return json({ error: "Invalid multipart form data." }, 400);
    }
    const f = form.get("file");
    if (!(f instanceof File)) {
      return json({ error: "Missing image file." }, 400);
    }
    if (!f.type.startsWith("image/")) {
      return json({ error: "Only image uploads are allowed." }, 400);
    }
    if (f.size > MAX_BYTES) {
      return json({ error: "Image is too large (max 10MB)." }, 413);
    }
    fileField = f;
    rawFolder = String(form.get("folder") || "card-images").trim();
    requestedPublicId = String(form.get("public_id") || "").trim();
  } else {
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid JSON body." }, 400);
    }
    const sourceUrl = String(body.sourceUrl || "").trim();
    if (!sourceUrl.startsWith(`https://govervcxumkbpmnnotpr.supabase.co/storage/v1/object/public/`)) {
      return json({ error: "Only public Supabase Storage URLs can be imported." }, 400);
    }
    fileField = sourceUrl;
    rawFolder = String(body.folder || "card-images").trim();
    requestedPublicId = String(body.public_id || "").trim();
  }

  const folder = ALLOWED_FOLDERS.has(rawFolder) ? `yanks-tcg/${rawFolder}` : "yanks-tcg/card-images";
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signable: Record<string, string> = { folder, timestamp };
  if (requestedPublicId) {
    signable.public_id = requestedPublicId.replace(/[^a-zA-Z0-9._/-]/g, "_").replace(/^\/+|\/+$/g, "");
  }
  const signature = await signParams(signable, apiSecret);

  const cldForm = new FormData();
  cldForm.append("file", fileField);
  cldForm.append("api_key", apiKey);
  cldForm.append("timestamp", timestamp);
  cldForm.append("folder", folder);
  if (signable.public_id) cldForm.append("public_id", signable.public_id);
  cldForm.append("signature", signature);

  const cldRes = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`, {
    method: "POST",
    body: cldForm,
  });

  const cldText = await cldRes.text();
  let cldJson: Record<string, unknown> = {};
  try {
    cldJson = JSON.parse(cldText);
  } catch {
    return json({ error: `Cloudinary HTTP ${cldRes.status}`, detail: cldText.slice(0, 240) }, 502);
  }

  if (!cldRes.ok || typeof cldJson.secure_url !== "string") {
    const errObj = cldJson.error as Record<string, unknown> | undefined;
    return json({ error: String(errObj?.message || "Cloudinary upload failed.") }, 502);
  }

  return json({
    ok: true,
    publicUrl: optimizeCloudinaryUrl(cldJson.secure_url),
    rawUrl: cldJson.secure_url,
    publicId: cldJson.public_id,
    bytes: cldJson.bytes,
    width: cldJson.width,
    height: cldJson.height,
    format: cldJson.format,
  });
});
