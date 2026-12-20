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
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Bell, CheckCircle2, Copy, Loader2, MessageCircle, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { buildWhatsAppLink, toWhatsAppNumber } from "@/lib/utils";
import { formatInr } from "@/lib/inventory";
import { SELLER_NAME } from "@/config";
import { toast } from "sonner";

export interface OptInRecipient {
  id: string;
  buyer_name: string | null;
  buyer_phone: string;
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
  const [messageTemplate, setMessageTemplate] = useState("");

  useEffect(() => {
    if (!open) return;
    setStep(confirmMode ? "confirm" : "send");
    const origin = typeof window !== "undefined" ? window.location.origin : "https://yanks-tcg.vercel.app";
    const pricePart = cardPrice != null ? ` at ${formatInr(cardPrice)}` : "";
    setMessageTemplate(
      `Hi {name}! Good news from ${SELLER_NAME}, ${cardName} is now live${pricePart}. Grab yours here:\n${origin}/item/${cardId}`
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
        toast.error(error.message || "Failed to load opted-in trainers.");
      } else {
        setRecipients((data as OptInRecipient[]) ?? []);
      }
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [open, cardId, cardName, cardPrice, confirmMode, initialRecipients]);

  const pendingRecipients = useMemo(
    () => recipients.filter((r) => !r.notified_at),
    [recipients]
  );

  const buildMessageFor = (name: string | null) =>
    messageTemplate.replace(/\{name\}/g, name?.trim() || "Trainer");

  const markNotified = async (phones: string[]) => {
    if (phones.length === 0) return;
    const { error } = await supabase.rpc("mark_opt_ins_notified", {
      _card_id: cardId,
      _buyer_phones: phones,
    });
    if (error) {
      console.error("Error marking notified:", error);
      toast.error("Couldn't mark as notified");
      return;
    }
    const nowIso = new Date().toISOString();
    setRecipients((prev) =>
      prev.map((r) => (phones.includes(r.buyer_phone) ? { ...r, notified_at: nowIso } : r))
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

  const handleSendOne = (recipient: OptInRecipient) => {
    const url = buildWhatsAppLink(recipient.buyer_phone, buildMessageFor(recipient.buyer_name));
    window.open(url, "_blank", "noopener,noreferrer");
    markNotified([recipient.buyer_phone]);
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(buildMessageFor("Trainer"));
      toast.success("Message copied!");
    } catch {
      toast.error("Couldn't copy message");
    }
  };

  const handleCopyNumbers = async () => {
    const list = pendingRecipients.map((r) => toWhatsAppNumber(r.buyer_phone)).join(", ");
    if (!list) {
      toast.info("No pending numbers left.");
      return;
    }
    try {
      await navigator.clipboard.writeText(list);
      toast.success(`Copied ${pendingRecipients.length} number${pendingRecipients.length === 1 ? "" : "s"} for WhatsApp Broadcast!`);
    } catch {
      toast.error("Couldn't copy numbers");
    }
  };

  const handleMarkAllNotified = async () => {
    const phones = pendingRecipients.map((r) => r.buyer_phone);
    if (phones.length === 0) return;
    setBusy(true);
    await markNotified(phones);
    setBusy(false);
    toast.success(`Marked ${phones.length} trainer${phones.length === 1 ? "" : "s"} as notified.`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-amber-400" />
            {step === "confirm" ? "Notify opted-in trainers?" : "Send WhatsApp Notifications"}
          </DialogTitle>
          <DialogDescription>
            {step === "confirm"
              ? `${pendingRecipients.length} opted-in trainer${pendingRecipients.length === 1 ? "" : "s"} asked to be notified when "${cardName}" goes live. Would you like to send WhatsApp notifications now?`
              : `Open WhatsApp for each opted-in trainer below, or copy the message and numbers for a WhatsApp Broadcast list.`}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading opt-in list…
          </div>
        ) : step === "confirm" ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 flex items-center gap-3 text-sm">
              <Users className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <p className="font-semibold text-foreground">
                  {pendingRecipients.length} pending · {recipients.length} total opted in
                </p>
                <p className="text-xs text-muted-foreground">
                  WhatsApp opens one chat at a time (or copy all numbers for a Broadcast list) to avoid browser popup blocks.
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
                className="bg-success hover:bg-success/90 text-success-foreground font-bold"
              >
                {busy ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <MessageCircle className="w-4 h-4 mr-1.5" />}
                {onConfirmGoLive ? "Go Live & Notify" : "Open Notify List"}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  Message template (uses <code className="normal-case text-foreground">{"{name}"}</code>)
                </p>
                <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={handleCopyMessage}>
                  <Copy className="w-3.5 h-3.5 mr-1" /> Copy message
                </Button>
              </div>
              <Textarea
                rows={4}
                value={messageTemplate}
                onChange={(e) => setMessageTemplate(e.target.value)}
              />
            </div>

            {recipients.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                No opted-in trainers with phone numbers for this item yet.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    {pendingRecipients.length} pending · {recipients.length - pendingRecipients.length} notified
                  </p>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={handleCopyNumbers}
                      disabled={pendingRecipients.length === 0}
                    >
                      <Copy className="w-3.5 h-3.5 mr-1" /> Copy numbers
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
                                Notified
                              </Badge>
                            ) : (
                              <Badge className="px-1.5 py-0 text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                Pending
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground tabular-nums">{r.buyer_phone}</p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant={sent ? "outline" : "default"}
                          onClick={() => handleSendOne(r)}
                          className={
                            sent
                              ? "shrink-0 h-8 text-xs"
                              : "shrink-0 h-8 text-xs bg-success hover:bg-success/90 text-success-foreground font-semibold"
                          }
                        >
                          <MessageCircle className="w-3.5 h-3.5 mr-1" />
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
