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
import { AlertCircle, CheckCircle2, Copy, Loader2, Mail, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SELLER_NAME } from "@/config";
import { toast } from "sonner";

export type EmailAlertMode = "live" | "pre_order";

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
  mode?: EmailAlertMode;
  initialRecipients?: OptInRecipient[];
}

function getDefaultEmailTemplate(mode: EmailAlertMode, cardId: string, cardName: string) {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://yanks-tcg.vercel.app";
  const url = `${origin}/item/${cardId}`;
  if (mode === "pre_order") {
    return {
      subject: `Pre-Order now open: ${cardName} on ${SELLER_NAME}`,
      message: `Early access is here! Pre-Orders are now open for ${cardName} on ${SELLER_NAME}. Visit the link below to check the price, details, and reserve yours before slots fill up:\n${url}`,
    };
  }
  return {
    subject: `${cardName} is now live on ${SELLER_NAME}`,
    message: `Good news! ${cardName} is now live on ${SELLER_NAME}. Limited stock is available, so visit the link below to check the price and grab yours before it sells out:\n${url}`,
  };
}

export function NotifyOptInsDialog({
  open,
  onOpenChange,
  cardId,
  cardName,
  mode = "live",
  initialRecipients,
}: NotifyOptInsDialogProps) {
  const [selectedMode, setSelectedMode] = useState<EmailAlertMode>(mode);
  const [recipients, setRecipients] = useState<OptInRecipient[]>(initialRecipients ?? []);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [subjectTemplate, setSubjectTemplate] = useState("");
  const [messageTemplate, setMessageTemplate] = useState("");
  const [emailConfigError, setEmailConfigError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedMode(mode);
    setEmailConfigError(null);
    const tpl = getDefaultEmailTemplate(mode, cardId, cardName);
    setSubjectTemplate(tpl.subject);
    setMessageTemplate(tpl.message);

    if (initialRecipients) {
      setRecipients(initialRecipients);
      return;
    }

    let mounted = true;
    setLoading(true);
    supabase.rpc("get_opt_ins_for_card", { _card_id: cardId }).then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        console.error("Error loading email alerts:", error);
        toast.error(error.message || "Failed to load email subscribers.");
      } else {
        setRecipients((data as OptInRecipient[]) ?? []);
      }
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [open, cardId, cardName, mode, initialRecipients]);

  const handleModeChange = (nextMode: EmailAlertMode) => {
    setSelectedMode(nextMode);
    const tpl = getDefaultEmailTemplate(nextMode, cardId, cardName);
    setSubjectTemplate(tpl.subject);
    setMessageTemplate(tpl.message);
  };

  const emailRecipients = useMemo(
    () => recipients.filter((r) => Boolean(r.buyer_email)),
    [recipients]
  );
  const pendingEmailRecipients = useMemo(
    () => emailRecipients.filter((r) => !r.notified_at),
    [emailRecipients]
  );

  const markNotified = async (ids: string[]) => {
    if (ids.length === 0) return;
    const { error } = await supabase.rpc("mark_opt_ins_notified", {
      _card_id: cardId,
      _ids: ids,
    });
    if (error) {
      console.error("Error marking notified:", error);
      toast.error("Couldn't mark as sent");
      return;
    }
    const nowIso = new Date().toISOString();
    setRecipients((prev) =>
      prev.map((r) => (ids.includes(r.id) ? { ...r, notified_at: nowIso } : r))
    );
  };

  const sendEmails = async (targetIds?: string[], includeAlreadyNotified = false) => {
    setBusy(true);
    setEmailConfigError(null);
    const { data, error } = await supabase.functions.invoke("notify-coming-soon-email", {
      body: {
        card_id: cardId,
        mode: selectedMode,
        subject: subjectTemplate,
        message: messageTemplate,
        recipient_ids: targetIds,
        include_already_notified: includeAlreadyNotified,
      },
    });
    setBusy(false);

    if (error) {
      let msg = error.message || "Failed to send emails.";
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

    const result = (data ?? {}) as { sent?: number; failed?: number; errors?: string[] };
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
        `Sent ${sent} ${selectedMode === "pre_order" ? "Pre-Order" : "Live"} email${sent === 1 ? "" : "s"}${failed > 0 ? ` (${failed} failed)` : ""}!`
      );
    } else if (failed > 0) {
      toast.error(`All ${failed} email${failed === 1 ? "" : "s"} failed to send.`);
      if (result.errors?.[0]) setEmailConfigError(result.errors[0]);
    } else {
      toast.info("No pending email subscribers to notify.");
    }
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
    const ids = pendingEmailRecipients.map((r) => r.id);
    if (ids.length === 0) return;
    setBusy(true);
    await markNotified(ids);
    setBusy(false);
    toast.success(`Marked ${ids.length} subscriber${ids.length === 1 ? "" : "s"} as sent.`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="w-5 h-5 text-amber-400" />
            Email Alerts
          </DialogTitle>
          <DialogDescription>
            Emails trigger automatically when <strong>{cardName}</strong> moves to Pre-Order or Live. Prices are never shown in emails.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading email list...
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 p-1">
              <button
                type="button"
                onClick={() => handleModeChange("live")}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                  selectedMode === "live"
                    ? "bg-amber-500 text-slate-950"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Now Live Template
              </button>
              <button
                type="button"
                onClick={() => handleModeChange("pre_order")}
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                  selectedMode === "pre_order"
                    ? "bg-indigo-500 text-white"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Pre-Order Template
              </button>
            </div>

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
                Message body (no price, link included)
              </p>
              <Textarea
                rows={4}
                value={messageTemplate}
                onChange={(e) => setMessageTemplate(e.target.value)}
              />
            </div>

            {emailRecipients.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                No email subscribers for this item yet.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    {pendingEmailRecipients.length} pending · {emailRecipients.length - pendingEmailRecipients.length} sent
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {pendingEmailRecipients.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 text-xs font-bold gradient-gold text-primary-foreground"
                        onClick={() => sendEmails()}
                        disabled={busy}
                      >
                        {busy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Send className="w-3.5 h-3.5 mr-1" />}
                        Send {pendingEmailRecipients.length} Email{pendingEmailRecipients.length === 1 ? "" : "s"}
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
                      disabled={busy || pendingEmailRecipients.length === 0}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Mark sent
                    </Button>
                  </div>
                </div>

                <ul className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {emailRecipients.map((r) => {
                    const sent = Boolean(r.notified_at);
                    return (
                      <li
                        key={r.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background/40 p-2.5 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold truncate flex items-center gap-1.5">
                            <span className="truncate">{r.buyer_name || "Trainer"}</span>
                            {sent ? (
                              <Badge className="px-1.5 py-0 text-[10px] bg-success/20 text-success border border-success/30">
                                Sent
                              </Badge>
                            ) : (
                              <Badge className="px-1.5 py-0 text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                Pending
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">{r.buyer_email}</p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant={sent ? "outline" : "default"}
                          disabled={busy}
                          onClick={() => sendEmails([r.id], sent)}
                          className="shrink-0 h-8 text-xs"
                        >
                          <Mail className="w-3.5 h-3.5 mr-1" />
                          {sent ? "Resend" : "Send"}
                        </Button>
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
