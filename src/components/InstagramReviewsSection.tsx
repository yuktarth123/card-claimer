import React from "react";
import { ExternalLink, Instagram, ShieldCheck } from "lucide-react";
import AppLogo from "@/components/AppLogo";
import { Button } from "@/components/ui/button";
import {
  INSTAGRAM_HANDLE,
  INSTAGRAM_PROFILE_URL,
  INSTAGRAM_REVIEWS_HIGHLIGHT_URL,
  SELLER_NAME,
} from "@/config";
import { cn } from "@/lib/utils";

interface InstagramReviewsSectionProps {
  className?: string;
}

const InstagramReviewsSection: React.FC<InstagramReviewsSectionProps> = ({
  className,
}) => {
  return (
    <section id="reviews" aria-labelledby="reviews-heading" className={cn(className)}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <h2 id="reviews-heading" className="text-lg font-bold">
          Customer Reviews
        </h2>
        <a
          href={INSTAGRAM_PROFILE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <Instagram className="w-3.5 h-3.5" />
          @{INSTAGRAM_HANDLE}
        </a>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-20 h-48 w-48 rounded-full bg-gradient-to-br from-fuchsia-500/15 via-pink-500/10 to-amber-400/15 blur-2xl"
        />

        <div className="relative flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5">
          {/* Instagram Highlight story ring */}
          <a
            href={INSTAGRAM_REVIEWS_HIGHLIGHT_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open ${SELLER_NAME} Instagram Reviews highlight`}
            className="group shrink-0 self-start sm:self-center flex flex-col items-center gap-1.5"
          >
            <div className="p-[3px] rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-fuchsia-600 shadow-lg group-hover:scale-105 transition-transform">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full p-[3px] bg-card">
                <div className="w-full h-full rounded-full overflow-hidden bg-background flex items-center justify-center">
                  <AppLogo
                    className="w-full h-full object-cover"
                    alt={`${SELLER_NAME} Reviews`}
                  />
                </div>
              </div>
            </div>
            <span className="text-[11px] font-semibold tracking-wide text-muted-foreground group-hover:text-foreground transition-colors">
              Reviews
            </span>
          </a>

          <div className="flex-1 min-w-0 space-y-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-success/15 border border-success/30 text-[11px] font-semibold text-success">
              <ShieldCheck className="w-3.5 h-3.5" />
              Verified on Instagram
            </div>
            <p className="font-display font-bold text-lg sm:text-xl leading-snug">
              Real buyer feedback, pulls &amp; delivery updates
            </p>
            <p className="text-sm text-muted-foreground max-w-xl">
              Tap to open our Instagram Reviews story highlight and see what collectors have to say about ordering from {SELLER_NAME}.
            </p>
          </div>

          <div className="flex flex-col sm:flex-col gap-2 shrink-0 w-full sm:w-auto">
            <Button
              asChild
              className="gradient-gold text-primary-foreground font-bold w-full sm:w-auto"
            >
              <a
                href={INSTAGRAM_REVIEWS_HIGHLIGHT_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Instagram className="w-4 h-4 mr-2" />
                Open Reviews
                <ExternalLink className="w-3.5 h-3.5 ml-1.5 opacity-80" />
              </a>
            </Button>
            <Button asChild variant="outline" size="sm" className="w-full sm:w-auto">
              <a
                href={INSTAGRAM_PROFILE_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Follow @{INSTAGRAM_HANDLE}
              </a>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
};

export default InstagramReviewsSection;
