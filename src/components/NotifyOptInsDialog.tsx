import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { AlertCircle, Bell, CheckCircle2, Copy, Loader2, Mail, MessageCircle, Send, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { buildWhatsAppLink } from "@/lib/utils";
import { formatInr } from "@/lib/inventory";
import { SELLER_NAME } from "@/config";
import { toast } from "sonner";

export interface OptInRecipient {
  id: string;
  buyer_name: string | null;
  buyer_email: string | null;
  buyer_phone: string | null;
  channel: string;
  notified_at: string | null;
  created_at: string;
}

interface NotifyOptInsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cardId: string;
  cardName: string;
  cardPrice?: number | string | null;
  /** When true, asks admin to confirm sending notifications right after going live. */
  confirmMode?: boolean;
  /** If provided, called when admin confirms going live (with notify choice). */
  onConfirmGoLive?: (shouldNotify: boolean) => Promise<void> | void;
  /** Initial recipients if already fetched by caller. */
  initialRecipients?: OptInRecipient[];
}

export function NotifyOptInsDialog({
  open,
  onOpenChange,
  cardId,
  cardName,
  cardPrice,
  confirmMode = false,
  onConfirmGoLive,
  initialRecipients,
}: NotifyOptInsDialogProps) {
  const [step, setStep] = useState<"confirm" | "send">(confirmMode ? "confirm" : "send");
  const [recipients, setRecipients] = useState<OptInRecipient[]>(initialRecipients ?? []);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [subjectTemplate, setSubjectTemplate] = useState("");
  const [messageTemplate, setMessageTemplate] = useState("");
  const [emailConfigError, setEmailConfigError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(confirmMode ? "confirm" : "send");
    setEmailConfigError(null);
    const origin = typeof window !== "undefined" ? window.location.origin : "https://yanks-tcg.vercel.app";
    const priceNum = Number(cardPrice);
    const pricePart = cardPrice != null && Number.isFinite(priceNum) && priceNum > 0 ? ` at ${formatInr(priceNum)}` : "";
    setSubjectTemplate(`${cardName} is now live on ${SELLER_NAME}!`);
    setMessageTemplate(
      `Good news from ${SELLER_NAME}! ${cardName} is now live${pricePart}. Grab yours before it sells out:\n${origin}/item/${cardId}`
    );

    if (initialRecipients) {
      setRecipients(initialRecipients);
      return;
    }

    let mounted = true;
    setLoading(true);
    supabase.rpc("get_opt_ins_for_card", { _card_id: cardId }).then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        console.error("Error loading opt-ins:", error);
        toast.error(error.message || "Failed to load notification opt-ins.");
      } else {
        setRecipients((data as OptInRecipient[]) ?? []);
      }
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [open, cardId, cardName, cardPrice, confirmMode, initialRecipients]);

  const pendingRecipients = useMemo(() => recipients.filter((r) => !r.notified_at), [recipients]);
  const pendingEmailRecipients = useMemo(
    () => pendingRecipients.filter((r) => Boolean(r.buyer_email)),
    [pendingRecipients]
  );
  const pendingLegacyWaRecipients = useMemo(
    () => pendingRecipients.filter((r) => !r.buyer_email && Boolean(r.buyer_phone)),
    [pendingRecipients]
  );

  const buildMessageFor = (name: string | null) =>
    messageTemplate.replace(/\{name\}/g, name?.trim() || "Trainer");

  const markNotified = async (ids: string[]) => {
    if (ids.length === 0) return;
    const { error } = await supabase.rpc("mark_opt_ins_notified", {
      _card_id: cardId,
      _ids: ids,
    });
    if (error) {
      console.error("Error marking notified:", error);
      toast.error("Couldn't mark as notified");
      return;
    }
    const nowIso = new Date().toISOString();
    setRecipients((prev) =>
      prev.map((r) => (ids.includes(r.id) ? { ...r, notified_at: nowIso } : r))
    );
  };

  const handleConfirm = async (shouldNotify: boolean) => {
    if (onConfirmGoLive) {
      setBusy(true);
      await onConfirmGoLive(shouldNotify);
      setBusy(false);
    }
    if (shouldNotify) {
      setStep("send");
    } else {
      onOpenChange(false);
    }
  };

  const sendAutoEmails = async (targetIds?: string[], includeAlreadyNotified = false) => {
    setBusy(true);
    setEmailConfigError(null);
    const { data, error } = await supabase.functions.invoke("notify-coming-soon-email", {
      body: {
        card_id: cardId,
        subject: subjectTemplate,
        message: messageTemplate,
        recipient_ids: targetIds,
        include_already_notified: includeAlreadyNotified,
      },
    });
    setBusy(false);

    if (error) {
      let msg = error.message || "Failed to send notification emails.";
      try {
        const ctx = (error as { context?: Response }).context;
        if (ctx && typeof ctx.json === "function") {
          const parsed = (await ctx.json()) as { error?: string; code?: string };
          if (parsed?.error) msg = parsed.error;
          if (parsed?.code === "MISSING_RESEND_API_KEY") {
            setEmailConfigError(msg);
          }
        }
      } catch {
        // Keep generic message
      }
      toast.error(msg);
      return;
    }

    const result = (data ?? {}) as { sent?: number; failed?: number; total?: number; errors?: string[] };
    const sent = result.sent ?? 0;
    const failed = result.failed ?? 0;

    if (sent > 0) {
      const nowIso = new Date().toISOString();
      const targetSet = targetIds ? new Set(targetIds) : null;
      setRecipients((prev) =>
        prev.map((r) => {
          if (!r.buyer_email) return r;
          if (targetSet && !targetSet.has(r.id)) return r;
          if (!includeAlreadyNotified && r.notified_at) return r;
          return { ...r, notified_at: nowIso };
        })
      );
      toast.success(
        `Sent ${sent} email${sent === 1 ? "" : "s"}${failed > 0 ? ` (${failed} failed)` : ""}!`
      );
    } else if (failed > 0) {
      toast.error(`All ${failed} email${failed === 1 ? "" : "s"} failed to send.`);
      if (result.errors?.[0]) setEmailConfigError(result.errors[0]);
    } else {
      toast.info("No pending email subscribers to notify.");
    }
  };

  const handleSendWhatsAppLegacy = (recipient: OptInRecipient) => {
    if (!recipient.buyer_phone) return;
    const url = buildWhatsAppLink(recipient.buyer_phone, `Hi ${recipient.buyer_name?.trim() || "Trainer"}! ${buildMessageFor(recipient.buyer_name)}`);
    window.open(url, "_blank", "noopener,noreferrer");
    markNotified([recipient.id]);
  };

  const handleCopyEmails = async () => {
    const list = pendingEmailRecipients.map((r) => r.buyer_email).filter(Boolean).join(", ");
    if (!list) {
      toast.info("No pending email addresses left.");
      return;
    }
    try {
      await navigator.clipboard.writeText(list);
      toast.success(`Copied ${pendingEmailRecipients.length} email${pendingEmailRecipients.length === 1 ? "" : "s"}!`);
    } catch {
      toast.error("Couldn't copy email addresses");
    }
  };

  const handleMarkAllNotified = async () => {
    const ids = pendingRecipients.map((r) => r.id);
    if (ids.length === 0) return;
    setBusy(true);
    await markNotified(ids);
    setBusy(false);
    toast.success(`Marked ${ids.length} subscriber${ids.length === 1 ? "" : "s"} as notified.`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-amber-400" />
            {step === "confirm" ? "Notify waiting buyers?" : "Send Back-in-Stock Emails"}
          </DialogTitle>
          <DialogDescription>
            {step === "confirm"
              ? `${pendingRecipients.length} buyer${pendingRecipients.length === 1 ? "" : "s"} asked to be notified when "${cardName}" goes live.`
              : `Send an automated email to all pending email subscribers in one click.`}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading opt-in list...
          </div>
        ) : step === "confirm" ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 flex items-center gap-3 text-sm">
              <Users className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <p className="font-semibold text-foreground">
                  {pendingEmailRecipients.length} email · {pendingLegacyWaRecipients.length} legacy WhatsApp pending
                </p>
                <p className="text-xs text-muted-foreground">
                  Review the subject and message next, then trigger automatic emails in one tap.
                </p>
              </div>
            </div>
            <DialogFooter className="flex-col sm:flex-row gap-2">
              <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
                Cancel
              </Button>
              <Button variant="outline" onClick={() => handleConfirm(false)} disabled={busy}>
                {onConfirmGoLive ? "Go Live Only" : "Skip"}
              </Button>
              <Button
                onClick={() => handleConfirm(true)}
                disabled={busy}
                className="gradient-gold text-primary-foreground font-bold"
              >
                {busy ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Mail className="w-4 h-4 mr-1.5" />}
                {onConfirmGoLive ? "Go Live & Notify" : "Review & Send Emails"}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            {emailConfigError && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 flex items-start gap-2.5 text-xs text-destructive">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{emailConfigError}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Email Subject
              </p>
              <Input
                value={subjectTemplate}
                onChange={(e) => setSubjectTemplate(e.target.value)}
                maxLength={180}
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                Message body (uses <code className="normal-case text-foreground">{"{name}"}</code>)
              </p>
              <Textarea
                rows={4}
                value={messageTemplate}
                onChange={(e) => setMessageTemplate(e.target.value)}
              />
            </div>

            {recipients.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                No opted-in buyers for this item yet.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    {pendingEmailRecipients.length} email pending
                    {pendingLegacyWaRecipients.length > 0 ? ` · ${pendingLegacyWaRecipients.length} WhatsApp legacy` : ""}
                    {` · ${recipients.length - pendingRecipients.length} notified`}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {pendingEmailRecipients.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs font-bold gradient-gold text-primary-foreground"
                        onClick={() => sendAutoEmails()}
                        disabled={busy}
                      >
                        {busy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Send className="w-3.5 h-3.5 mr-1" />}
                        Send {pendingEmailRecipients.length} Auto Email{pendingEmailRecipients.length === 1 ? "" : "s"}
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={handleCopyEmails}
                      disabled={pendingEmailRecipients.length === 0}
                    >
                      <Copy className="w-3.5 h-3.5 mr-1" /> Copy emails
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-8 text-xs"
                      onClick={handleMarkAllNotified}
                      disabled={busy || pendingRecipients.length === 0}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Mark all sent
                    </Button>
                  </div>
                </div>

                <ul className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {recipients.map((r) => {
                    const sent = Boolean(r.notified_at);
                    const hasEmail = Boolean(r.buyer_email);
                    return (
                      <li
                        key={r.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/40 p-2.5 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate flex items-center gap-1.5">
                            <span className="truncate">{r.buyer_name || "Trainer"}</span>
                            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                              {hasEmail ? "Email" : "WhatsApp"}
                            </Badge>
                            {sent ? (
                              <Badge className="px-1.5 py-0 text-[10px] bg-success/20 text-success border border-success/30">
                                Notified
                              </Badge>
                            ) : (
                              <Badge className="px-1.5 py-0 text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                Pending
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {r.buyer_email || r.buyer_phone}
                          </p>
                        </div>
                        {hasEmail ? (
                          <Button
                            type="button"
                            size="sm"
                            variant={sent ? "outline" : "default"}
                            disabled={busy}
                            onClick={() => sendAutoEmails([r.id], sent)}
                            className="shrink-0 h-8 text-xs"
                          >
                            <Mail className="w-3.5 h-3.5 mr-1" />
                            {sent ? "Resend" : "Send"}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant={sent ? "outline" : "default"}
                            onClick={() => handleSendWhatsAppLegacy(r)}
                            className={
                              sent
                                ? "shrink-0 h-8 text-xs"
                                : "shrink-0 h-8 text-xs bg-success hover:bg-success/90 text-success-foreground font-semibold"
                            }
                          >
                            <MessageCircle className="w-3.5 h-3.5 mr-1" />
                            {sent ? "Ping again" : "Ping WA"}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
