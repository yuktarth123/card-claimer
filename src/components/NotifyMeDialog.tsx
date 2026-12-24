import { useEffect, useState, type FormEvent } from "react";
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
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, Clock, Loader2, Mail } from "lucide-react";
import { isValidEmail, recordNotifyOptIn } from "@/lib/inventory";
import { trackEvent } from "@/lib/analytics";
import { COMING_SOON_BADGE_LABEL } from "@/config";
import { toast } from "sonner";

interface NotifyMeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cardId: string;
  cardName: string;
  cardImage?: string | null;
  source: "card_tile" | "detail_page";
  onSubscribed?: (alreadySubscribed: boolean) => void;
}

export function NotifyMeDialog({
  open,
  onOpenChange,
  cardId,
  cardName,
  cardImage,
  source,
  onSubscribed,
}: NotifyMeDialogProps) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submittedState, setSubmittedState] = useState<"new" | "already" | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmittedState(null);
    if (typeof window !== "undefined") {
      setEmail(localStorage.getItem("tcg_buyer_email") || "");
      setName(localStorage.getItem("tcg_buyer_name") || "");
    }
  }, [open, cardId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }
    setError(null);
    setSubmitting(true);

    const res = await recordNotifyOptIn(cardId, {
      buyerEmail: cleanedEmail,
      buyerName: name.trim(),
      source,
    });

    setSubmitting(false);

    if (!res.ok) {
      setError(res.error || "Couldn't subscribe right now. Please try again.");
      return;
    }

    if (typeof window !== "undefined") {
      localStorage.setItem("tcg_buyer_email", cleanedEmail);
      if (name.trim()) {
        localStorage.setItem("tcg_buyer_name", name.trim());
      }
    }

    if (!res.alreadySubscribed) {
      trackEvent("notify_submit", { cardId, cardName, metadata: { source } });
    }
    setSubmittedState(res.alreadySubscribed ? "already" : "new");
    onSubscribed?.(Boolean(res.alreadySubscribed));
    toast.success(
      res.alreadySubscribed
        ? "You're already on the alert list for this item!"
        : "You're on the list! We'll email you when it drops."
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail className="w-5 h-5 text-amber-400" />
            Get Email Alert
          </DialogTitle>
          <DialogDescription>
            We'll email you automatically the moment this item goes live. No WhatsApp message needed.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-3 rounded-xl border border-border bg-muted/30 p-2.5">
          {cardImage ? (
            <img
              src={cardImage}
              alt={cardName}
              className="w-12 h-12 rounded-lg object-contain bg-white p-0.5 shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5 text-amber-400" />
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold text-sm leading-tight line-clamp-2">{cardName}</p>
            <Badge className="px-1.5 py-0 text-[10px] bg-amber-500 text-slate-950 font-extrabold border-0">
              {COMING_SOON_BADGE_LABEL}
            </Badge>
          </div>
        </div>

        {submittedState ? (
          <div className="space-y-4 py-2 text-center">
            <div className="mx-auto w-12 h-12 rounded-full bg-success/15 border border-success/40 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6 text-success" />
            </div>
            <div className="space-y-1">
              <p className="font-bold text-base">
                {submittedState === "already" ? "Already subscribed!" : "You're on the list!"}
              </p>
              <p className="text-sm text-muted-foreground">
                We'll send an automatic email to{" "}
                <span className="font-semibold text-foreground">{email.trim().toLowerCase()}</span> as soon as this drop is live.
              </p>
            </div>
            <DialogFooter className="sm:justify-center">
              <Button onClick={() => onOpenChange(false)} className="w-full sm:w-auto">
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor={`notify-email-${cardId}`}>Email address *</Label>
              <Input
                id={`notify-email-${cardId}`}
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                required
                autoFocus
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`notify-name-${cardId}`}>Name (optional)</Label>
              <Input
                id={`notify-name-${cardId}`}
                type="text"
                autoComplete="name"
                placeholder="Your name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
              />
            </div>
            {error && <p className="text-xs font-medium text-destructive">{error}</p>}
            <DialogFooter className="flex-col sm:flex-row gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="gradient-gold text-primary-foreground font-bold shadow-glow hover:opacity-90"
              >
                {submitting ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : <Mail className="w-4 h-4 mr-1.5" />}
                Notify Me
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
