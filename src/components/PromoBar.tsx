import React from "react";
import { Car, Instagram, MessageCircle } from "lucide-react";
import {
  HOT_WHEELS_SITE_URL,
  INSTAGRAM_HANDLE,
  INSTAGRAM_PROFILE_URL,
  SELLER_NAME,
  WHATSAPP_GROUP_LINK,
} from "@/config";
import { cn } from "@/lib/utils";

interface PromoBarProps {
  className?: string;
}

// Ultra-minimal footer bar (Option C): keeps categories and Customer Reviews
// uncluttered while grouping WhatsApp, Instagram, and Yanks Diecast neatly at
// the bottom of the page.
const PromoBar: React.FC<PromoBarProps> = ({ className }) => {
  return (
    <footer
      className={cn(
        "border-t border-border pt-5 pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs sm:text-sm text-muted-foreground",
        className
      )}
    >
      <span className="font-display font-bold tracking-wide text-foreground/80">
        {SELLER_NAME}
      </span>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <a
          href={WHATSAPP_GROUP_LINK}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-success hover:text-success/80 font-medium transition-colors"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          WhatsApp Group
        </a>
        <a
          href={INSTAGRAM_PROFILE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 hover:text-foreground font-medium transition-colors"
        >
          <Instagram className="w-3.5 h-3.5" />
          @{INSTAGRAM_HANDLE}
        </a>
        <a
          href={HOT_WHEELS_SITE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 hover:text-primary font-medium transition-colors"
        >
          <Car className="w-3.5 h-3.5 text-primary" />
          Sister store: Yanks Diecast
        </a>
      </div>
    </footer>
  );
};

export default PromoBar;
