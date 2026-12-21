// Supabase Edge Function: notify-coming-soon-email
//
// Sends automated "Now Live" or "Pre-Order Open" emails to subscribers via
// Resend's HTTPS API. Never reveals prices in emails -- drives buyers straight
// to the product link on Yanks TCG.
//
// Authorized via either:
//   1. `x-internal-secret` matching `private.webhook_config` (Postgres trigger), OR
//   2. Authenticated admin Bearer JWT (`public.is_admin() === true`).
//
// Secrets:
//   RESEND_API_KEY (required)
//   EMAIL_FROM (optional, defaults to "Yanks TCG <onboarding@resend.dev>")

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-internal-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const STORE_ORIGIN = "https://yanks-tcg.vercel.app";
const SELLER_NAME = "Yanks TCG";

type EmailMode = "live" | "pre_order";

interface RequestBody {
  card_id?: string;
  mode?: EmailMode;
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
  photo_url: string | null;
  status: string;
  is_preorder: boolean;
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

function absolutePhotoUrl(photoUrl: string | null): string | null {
  if (!photoUrl) return null;
  if (/^https?:\/\//i.test(photoUrl)) return photoUrl;
  if (photoUrl.startsWith("/")) return `${STORE_ORIGIN}${photoUrl}`;
  return null;
}

function getTemplateDefaults(mode: EmailMode, cardName: string): {
  badgeLabel: string;
  badgeBg: string;
  badgeColor: string;
  accentGradient: string;
  ctaLabel: string;
  ctaBg: string;
  ctaColor: string;
  subject: string;
  message: string;
  footerReason: string;
} {
  if (mode === "pre_order") {
    return {
      badgeLabel: "Pre-Order Open",
      badgeBg: "#6366f1",
      badgeColor: "#ffffff",
      accentGradient: "linear-gradient(135deg,#171a33,#14141b)",
      ctaLabel: "View Product & Pre-Order",
      ctaBg: "#6366f1",
      ctaColor: "#ffffff",
      subject: `Pre-Order now open: ${cardName} on ${SELLER_NAME}`,
      message: `Early access is here! Pre-Orders are now open for ${cardName} on ${SELLER_NAME}. Visit the link below to check the price, details, and reserve yours before slots fill up.`,
      footerReason: `You received this email because you subscribed for email alerts on ${SELLER_NAME}.`,
    };
  }

  return {
    badgeLabel: "Now Live",
    badgeBg: "#f59e0b",
    badgeColor: "#09090b",
    accentGradient: "linear-gradient(135deg,#1f1b10,#14141b)",
    ctaLabel: "View Product & Claim Now",
    ctaBg: "#f59e0b",
    ctaColor: "#09090b",
    subject: `${cardName} is now live on ${SELLER_NAME}`,
    message: `Good news! ${cardName} is now live on ${SELLER_NAME}. Limited stock is available, so visit the link below to check the price and grab yours before it sells out.`,
    footerReason: `You received this email because you subscribed for email alerts on ${SELLER_NAME}.`,
  };
}

async function verifyCaller(
  req: Request,
  supabaseUrl: string,
  serviceRoleKey: string
): Promise<{ ok: true; via: "webhook" | "admin" } | { ok: false; status: number; error: string }> {
  // Path 1: Postgres trigger using private internal webhook secret.
  const internalSecret = req.headers.get("x-internal-secret");
  if (internalSecret && internalSecret.trim() !== "") {
    try {
      const verifyRes = await fetch(`${supabaseUrl}/rest/v1/rpc/verify_internal_webhook_secret`, {
        method: "POST",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ _secret: internalSecret }),
      });
      if (verifyRes.ok && (await verifyRes.json()) === true) {
        return { ok: true, via: "webhook" };
      }
      return { ok: false, status: 401, error: "Invalid internal webhook secret." };
    } catch {
      return { ok: false, status: 500, error: "Failed to verify webhook secret." };
    }
  }

  // Path 2: Authenticated admin JWT from /admin dashboard.
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, status: 401, error: "Authentication required." };
  }
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseAnonKey) {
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
    if (!res.ok || (await res.json()) !== true) {
      return { ok: false, status: 403, error: "Admin access required." };
    }
    return { ok: true, via: "admin" };
  } catch {
    return { ok: false, status: 500, error: "Failed to verify admin access." };
  }
}

function buildEmailHtml(opts: {
  recipientName: string;
  cardName: string;
  messageBody: string;
  itemUrl: string;
  photoUrl: string | null;
  tpl: ReturnType<typeof getTemplateDefaults>;
}): string {
  const safeMessageHtml = escapeHtml(opts.messageBody).replace(/\n/g, "<br/>");
  const imageBlock = opts.photoUrl
    ? `<div style="text-align:center;margin:20px 0;">
         <img src="${escapeHtml(opts.photoUrl)}" alt="${escapeHtml(opts.cardName)}" style="max-width:260px;max-height:260px;width:auto;height:auto;border-radius:12px;background:#ffffff;padding:8px;border:1px solid #27272a;" />
       </div>`
    : "";

  return `<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background:#0b0b0f;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#f4f4f5;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0b0b0f;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#14141b;border:1px solid #27272a;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:18px 24px;background:${opts.tpl.accentGradient};border-bottom:1px solid #27272a;text-align:center;">
                <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:${opts.tpl.badgeBg};color:${opts.tpl.badgeColor};font-size:11px;font-weight:800;letter-spacing:0.08em;text-transform:uppercase;">${escapeHtml(opts.tpl.badgeLabel)}</span>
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
                  <p style="margin:6px 0 0;font-size:13px;color:#a1a1aa;">Check the latest price &amp; availability on the product page.</p>
                </div>
                <div style="text-align:center;">
                  <a href="${escapeHtml(opts.itemUrl)}" style="display:inline-block;padding:12px 28px;border-radius:10px;background:${opts.tpl.ctaBg};color:${opts.tpl.ctaColor};font-size:14px;font-weight:800;text-decoration:none;">${escapeHtml(opts.tpl.ctaLabel)}</a>
                </div>
                <p style="margin:24px 0 0;font-size:12px;line-height:1.5;color:#71717a;text-align:center;">
                  ${escapeHtml(opts.tpl.footerReason)}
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

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Supabase service credentials are not configured." }, 500);
  }

  const authCheck = await verifyCaller(req, supabaseUrl, serviceRoleKey);
  if (!authCheck.ok) {
    return jsonResponse({ error: authCheck.error }, authCheck.status);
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

  // Never select price -- emails intentionally never reveal prices.
  const cardRes = await fetch(
    `${supabaseUrl}/rest/v1/cards?id=eq.${encodeURIComponent(cardId)}&select=id,name,photo_url,status,is_preorder&limit=1`,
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

  const mode: EmailMode =
    body.mode === "pre_order" || body.mode === "live"
      ? body.mode
      : card.is_preorder
      ? "pre_order"
      : "live";

  const tpl = getTemplateDefaults(mode, card.name);

  const filters = [`card_id=eq.${encodeURIComponent(cardId)}`, "buyer_email=not.is.null"];
  if (!body.include_already_notified) {
    filters.push("notified_at=is.null");
  }
  const notifRes = await fetch(
    `${supabaseUrl}/rest/v1/coming_soon_notifications?${filters.join("&")}&select=id,buyer_name,buyer_email,notified_at&order=created_at.desc`,
    { headers: adminHeaders }
  );
  if (!notifRes.ok) {
    return jsonResponse({ error: "Failed to load email subscribers." }, 500);
  }

  let rows = (await notifRes.json()) as NotificationRow[];
  if (Array.isArray(body.recipient_ids) && body.recipient_ids.length > 0) {
    const allowed = new Set(body.recipient_ids);
    rows = rows.filter((r) => allowed.has(r.id));
  }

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
    return jsonResponse({ sent: 0, failed: 0, total: 0, mode, errors: [] });
  }

  const itemUrl = `${STORE_ORIGIN}/item/${card.id}`;
  const photoUrl = absolutePhotoUrl(card.photo_url);
  const subjectTemplate =
    typeof body.subject === "string" && body.subject.trim()
      ? body.subject.trim().slice(0, 180)
      : tpl.subject;
  const messageTemplate =
    typeof body.message === "string" && body.message.trim()
      ? body.message.trim().slice(0, 2000)
      : tpl.message;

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
      messageBody: personalizedMessage,
      itemUrl,
      photoUrl,
      tpl,
    });
    const text = `Hi ${recipient.name},\n\n${personalizedMessage}\n\n${card.name}\n${itemUrl}\n\n${SELLER_NAME}`;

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
    mode,
    via: authCheck.via,
    errors: errors.slice(0, 10),
  });
});
