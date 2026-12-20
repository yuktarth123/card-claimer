import React from "react";
import { Car, ExternalLink, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HOT_WHEELS_SITE_URL, WHATSAPP_GROUP_LINK } from "@/config";
import { cn } from "@/lib/utils";

interface PromoBarProps {
  className?: string;
}

// Placed below Customer Reviews so shoppers land straight on categories first,
// while giving the WhatsApp drop-alert community clear visual priority over the
// sister-store cross-promo (Yanks Diecast).
const PromoBar: React.FC<PromoBarProps> = ({ className }) => {
  return (
    <section
      aria-labelledby="community-more-heading"
      className={cn(className)}
    >
      <h2 id="community-more-heading" className="text-lg font-bold mb-3">
        Community &amp; More
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-5 gap-3 md:gap-4">
        {/* Primary CTA: WhatsApp drop alerts */}
        <div className="md:col-span-3 relative overflow-hidden rounded-2xl border border-success/35 bg-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -right-16 h-40 w-40 rounded-full bg-success/10 blur-2xl"
          />
          <div className="relative w-12 h-12 rounded-xl bg-success/15 border border-success/30 flex items-center justify-center shrink-0">
            <MessageCircle className="w-6 h-6 text-success" />
          </div>
          <div className="relative flex-1 min-w-0 space-y-1">
            <p className="font-display font-bold text-lg leading-snug">
              WhatsApp Drop Alerts
            </p>
            <p className="text-sm text-muted-foreground">
              Get early drop times, restock pings, and live box break slots before they sell out.
            </p>
          </div>
          <Button
            asChild
            className="relative shrink-0 bg-success text-success-foreground hover:bg-success/90 font-bold w-full sm:w-auto"
          >
            <a
              href={WHATSAPP_GROUP_LINK}
              target="_blank"
              rel="noopener noreferrer"
            >
              Join Group
              <ExternalLink className="w-3.5 h-3.5 ml-1.5 opacity-85" />
            </a>
          </Button>
        </div>

        {/* Secondary CTA: Sister store cross-promo */}
        <div className="md:col-span-2 rounded-2xl border border-border bg-card/70 p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-muted border border-border flex items-center justify-center shrink-0">
              <Car className="w-5 h-5 text-primary" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-display font-bold text-base leading-snug">
                  Yanks Diecast
                </p>
                <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground border border-border">
                  Sister Store
                </span>
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Hot Wheels &amp; collector diecast from the same team.
              </p>
            </div>
          </div>
          <Button
            asChild
            variant="outline"
            size="sm"
            className="w-full sm:w-auto sm:self-end"
          >
            <a
              href={HOT_WHEELS_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Visit Store
              <ExternalLink className="w-3.5 h-3.5 ml-1.5 opacity-80" />
            </a>
          </Button>
        </div>
      </div>
    </section>
  );
};

export default PromoBar;
