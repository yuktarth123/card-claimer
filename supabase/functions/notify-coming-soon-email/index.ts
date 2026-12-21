// Supabase Edge Function: notify-coming-soon-email
//
// Admin-only endpoint that sends automated "Back in Stock / Now Live" emails
// to trainers who opted in via email on a Coming Soon listing, using Resend's
// HTTPS API.
//
// Secrets required:
//   supabase secrets set RESEND_API_KEY=re_... --project-ref govervcxumkbpmnnotpr
// Optional:
//   supabase secrets set EMAIL_FROM="Yanks TCG <alerts@yourdomain.com>" --project-ref govervcxumkbpmnnotpr

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const STORE_ORIGIN = "https://yanks-tcg.vercel.app";
const SELLER_NAME = "Yanks TCG";

interface RequestBody {
  card_id?: string;
  subject?: string;
  message?: string;
  recipient_ids?: string[];
  include_already_notified?: boolean;
}

interface NotificationRow {
  id: string;
  buyer_name: string | null;
  buyer_email: string | null;
  notified_at: string | null;
}

interface CardRow {
  id: string;
  name: string;
  price: number | string;
  sale_price: number | string | null;
  photo_url: string | null;
  status: string;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatInr(value: number | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

function absolutePhotoUrl(photoUrl: string | null): string | null {
  if (!photoUrl) return null;
  if (/^https?:\/\//i.test(photoUrl)) return photoUrl;
  if (photoUrl.startsWith("/")) return `${STORE_ORIGIN}${photoUrl}`;
  return null;
}

async function requireAdmin(req: Request): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Authentication required." };
  }
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !supabaseAnonKey) {
    return { ok: false, status: 500, error: "Auth verification is not configured." };
  }
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/rpc/is_admin`, {
      method: "POST",
      headers: {
        apikey: supabaseAnonKey,
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    if (!res.ok) {
      return { ok: false, status: 403, error: "Admin access required." };
    }
    const isAdmin = await res.json();
    if (isAdmin !== true) {
      return { ok: false, status: 403, error: "Admin access required." };
    }
    return { ok: true };
  } catch {
    return { ok: false, status: 500, error: "Failed to verify admin access." };
  }
}

function buildEmailHtml(opts: {
  recipientName: string;
  cardName: string;
  priceText: string | null;
  messageBody: string;
  itemUrl: string;
  photoUrl: string | null;
}): string {
  const safeMessageHtml = escapeHtml(opts.messageBody).replace(/\n/g, "<br/>");
  const imageBlock = opts.photoUrl
    ? `<div style="text-align:center;margin:20px 0;">
         <img src="${escapeHtml(opts.photoUrl)}" alt="${escapeHtml(opts.cardName)}" style="max-width:260px;max-height:260px;width:auto;height:auto;border-radius:12px;background:#ffffff;padding:8px;border:1px solid #27272a;" />
       </div>`
    : "";
  const priceLine = opts.priceText
    ? `<p style="margin:6px 0 0;font-size:18px;font-weight:700;color:#fbbf24;">${escapeHtml(opts.priceText)}</p>`
    : "";

  return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background:#0b0b0f;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#f4f4f5;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0b0b0f;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#14141b;border:1px solid #27272a;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:18px 24px;background:linear-gradient(135deg,#1f1b10,#14141b);border-bottom:1px solid #27272a;text-align:center;">
                <span style="display:inline-block;padding:4px 10px;border-radius:999px;background:#f59e0b;color:#09090b;font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;">Now Live</span>
                <h1 style="margin:12px 0 0;font-size:20px;font-weight:800;color:#ffffff;">${escapeHtml(SELLER_NAME)}</h1>
              </td>
            </tr>
            <tr>
              <td style="padding:24px;">
                <p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#e4e4e7;">Hi ${escapeHtml(opts.recipientName)},</p>
                <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#d4d4d8;">${safeMessageHtml}</p>
                ${imageBlock}
                <div style="text-align:center;margin:16px 0 22px;">
                  <p style="margin:0;font-size:16px;font-weight:700;color:#ffffff;">${escapeHtml(opts.cardName)}</p>
                  ${priceLine}
                </div>
                <div style="text-align:center;">
                  <a href="${escapeHtml(opts.itemUrl)}" style="display:inline-block;padding:12px 28px;border-radius:10px;background:#f59e0b;color:#09090b;font-size:14px;font-weight:800;text-decoration:none;">View &amp; Claim Now</a>
                </div>
                <p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#71717a;text-align:center;">
                  You received this email because you asked to be notified when this item went live on ${escapeHtml(SELLER_NAME)}.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const adminCheck = await requireAdmin(req);
  if (!adminCheck.ok) {
    return jsonResponse({ error: adminCheck.error }, adminCheck.status);
  }

  const resendApiKey = Deno.env.get("RESEND_API_KEY");
  if (!resendApiKey) {
    return jsonResponse(
      {
        error: "Email service not configured yet. Add RESEND_API_KEY in Supabase Edge Function Secrets.",
        code: "MISSING_RESEND_API_KEY",
      },
      503
    );
  }

  const fromAddress = Deno.env.get("EMAIL_FROM") || `${SELLER_NAME} <onboarding@resend.dev>`;
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Supabase service credentials are not configured." }, 500);
  }

  let body: RequestBody;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }

  const cardId = typeof body.card_id === "string" ? body.card_id.trim() : "";
  if (!/^[0-9a-f-]{36}$/i.test(cardId)) {
    return jsonResponse({ error: "Valid card_id is required." }, 400);
  }

  const adminHeaders = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json",
  };

  // Load card details.
  const cardRes = await fetch(
    `${supabaseUrl}/rest/v1/cards?id=eq.${encodeURIComponent(cardId)}&select=id,name,price,sale_price,photo_url,status&limit=1`,
    { headers: adminHeaders }
  );
  if (!cardRes.ok) {
    return jsonResponse({ error: "Failed to load listing details." }, 500);
  }
  const cards = (await cardRes.json()) as CardRow[];
  const card = cards[0];
  if (!card) {
    return jsonResponse({ error: "Listing not found." }, 404);
  }

  // Load opted-in recipients for this card.
  const filters = [`card_id=eq.${encodeURIComponent(cardId)}`, "buyer_email=not.is.null"];
  if (!body.include_already_notified) {
    filters.push("notified_at=is.null");
  }
  const notifRes = await fetch(
    `${supabaseUrl}/rest/v1/coming_soon_notifications?${filters.join("&")}&select=id,buyer_name,buyer_email,notified_at&order=created_at.desc`,
    { headers: adminHeaders }
  );
  if (!notifRes.ok) {
    return jsonResponse({ error: "Failed to load notification opt-ins." }, 500);
  }

  let rows = (await notifRes.json()) as NotificationRow[];
  if (Array.isArray(body.recipient_ids) && body.recipient_ids.length > 0) {
    const allowed = new Set(body.recipient_ids);
    rows = rows.filter((r) => allowed.has(r.id));
  }

  // Deduplicate by lowercase email so a buyer never gets two copies.
  const byEmail = new Map<string, { ids: string[]; name: string; email: string }>();
  for (const row of rows) {
    const email = (row.buyer_email ?? "").trim().toLowerCase();
    if (!email) continue;
    const existing = byEmail.get(email);
    if (existing) {
      existing.ids.push(row.id);
    } else {
      byEmail.set(email, {
        ids: [row.id],
        name: row.buyer_name?.trim() || "Trainer",
        email,
      });
    }
  }

  const recipients = Array.from(byEmail.values());
  if (recipients.length === 0) {
    return jsonResponse({ sent: 0, failed: 0, total: 0, errors: [] });
  }

  const itemUrl = `${STORE_ORIGIN}/item/${card.id}`;
  const effectivePrice = card.sale_price ?? card.price;
  const priceText = formatInr(effectivePrice);
  const photoUrl = absolutePhotoUrl(card.photo_url);
  const subjectTemplate =
    typeof body.subject === "string" && body.subject.trim()
      ? body.subject.trim().slice(0, 180)
      : `${card.name} is now live on ${SELLER_NAME}!`;
  const messageTemplate =
    typeof body.message === "string" && body.message.trim()
      ? body.message.trim().slice(0, 2000)
      : `Good news! ${card.name} is now live${priceText ? ` at ${priceText}` : ""}. Limited stock available, so grab yours before it sells out.`;

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];
  const notifiedIds: string[] = [];

  for (const recipient of recipients) {
    const personalizedSubject = subjectTemplate.replace(/\{name\}/g, recipient.name);
    const personalizedMessage = messageTemplate.replace(/\{name\}/g, recipient.name);
    const html = buildEmailHtml({
      recipientName: recipient.name,
      cardName: card.name,
      priceText,
      messageBody: personalizedMessage,
      itemUrl,
      photoUrl,
    });
    const text = `Hi ${recipient.name},\n\n${personalizedMessage}\n\n${card.name}${priceText ? ` (${priceText})` : ""}\n${itemUrl}\n\n${SELLER_NAME}`;

    try {
      const sendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [recipient.email],
          subject: personalizedSubject,
          html,
          text,
        }),
      });
      if (sendRes.ok) {
        sent += 1;
        notifiedIds.push(...recipient.ids);
      } else {
        failed += 1;
        const errBody = await sendRes.text();
        errors.push(`${recipient.email}: HTTP ${sendRes.status} ${errBody.slice(0, 180)}`);
      }
    } catch (err) {
      failed += 1;
      errors.push(`${recipient.email}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (notifiedIds.length > 0) {
    await fetch(
      `${supabaseUrl}/rest/v1/coming_soon_notifications?id=in.(${notifiedIds.map((id) => encodeURIComponent(id)).join(",")})`,
      {
        method: "PATCH",
        headers: { ...adminHeaders, Prefer: "return=minimal" },
        body: JSON.stringify({ notified_at: new Date().toISOString() }),
      }
    );
  }

  return jsonResponse({
    sent,
    failed,
    total: recipients.length,
    errors: errors.slice(0, 10),
  });
});
