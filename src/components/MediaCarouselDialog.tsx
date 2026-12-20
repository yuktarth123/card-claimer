"use client";

import React, { useState, useCallback, useEffect } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import useEmblaCarousel from "embla-carousel-react";
import { cn } from "@/lib/utils";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface MediaCarouselDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mediaUrls: string[];
  initialIndex?: number;
}

const MediaCarouselDialog: React.FC<MediaCarouselDialogProps> = ({
  open,
  onOpenChange,
  mediaUrls,
  initialIndex = 0,
}) => {
  const [emblaRef, emblaApi] = useEmblaCarousel({
    loop: true,
    startIndex: initialIndex,
  });
  const [prevBtnDisabled, setPrevBtnDisabled] = useState(true);
  const [nextBtnDisabled, setNextBtnDisabled] = useState(true);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [scrollSnaps, setScrollSnaps] = useState<number[]>([]);

  const scrollPrev = useCallback(() => emblaApi && emblaApi.scrollPrev(), [emblaApi]);
  const scrollNext = useCallback(() => emblaApi && emblaApi.scrollNext(), [emblaApi]);
  const scrollTo = useCallback((index: number) => emblaApi && emblaApi.scrollTo(index), [emblaApi]);

  const onSelect = useCallback((emblaApi: any) => {
    setSelectedIndex(emblaApi.selectedScrollSnap());
    setPrevBtnDisabled(!emblaApi.canScrollPrev());
    setNextBtnDisabled(!emblaApi.canScrollNext());
  }, []);

  const onInit = useCallback((emblaApi: any) => {
    setScrollSnaps(emblaApi.scrollSnapList());
    emblaApi.scrollTo(initialIndex, false); // Ensure initial index is set on init
  }, [emblaApi, initialIndex]);

  useEffect(() => {
    if (!emblaApi) return;

    onInit(emblaApi); // Call onInit when emblaApi is ready
    onSelect(emblaApi);
    emblaApi.on("reInit", onSelect);
    emblaApi.on("select", onSelect);
    emblaApi.on("init", onInit); // Listen for init event
    return () => {
      emblaApi.off("select", onSelect);
      emblaApi.off("reInit", onSelect);
      emblaApi.off("init", onInit);
    };
  }, [emblaApi, onSelect, onInit]);

  // Reset carousel to initial index when dialog opens
  useEffect(() => {
    if (open && emblaApi) {
      emblaApi.scrollTo(initialIndex, false);
      onSelect(emblaApi);
    }
  }, [open, emblaApi, initialIndex, onSelect]);

  if (!mediaUrls || mediaUrls.length === 0) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="fixed inset-0 left-0 top-0 z-50 flex h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 items-center justify-center overflow-hidden rounded-none border-none bg-black/90 p-0 shadow-none sm:rounded-none [&>button]:hidden">
        <DialogTitle className="sr-only">Media viewer</DialogTitle>

        <div className="relative flex h-full w-full flex-1 items-center justify-center p-4 sm:p-10">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close media viewer"
            className="fixed right-[max(1rem,env(safe-area-inset-right))] top-[max(1rem,env(safe-area-inset-top))] z-[60] h-10 w-10 rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/80 hover:text-white"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-5 w-5" />
          </Button>
          <div className="overflow-hidden w-full h-full flex items-center justify-center" ref={emblaRef}>
            <div className="flex h-full w-full">
              {mediaUrls.map((url, index) => (
                <div key={index} className="embla__slide flex-none min-w-0 flex items-center justify-center h-full w-full">
                  {url.match(/\.(mp4|webm|ogg)$/i) ? (
                    <video
                      src={url}
                      controls
                      autoPlay
                      loop
                      muted
                      playsInline
                      className="max-h-full max-w-full object-contain rounded-lg shadow-lg"
                    />
                  ) : (
                    <img
                      src={url}
                      alt={`Card media ${index + 1}`}
                      className="max-h-full max-w-full object-contain rounded-lg shadow-lg"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>

          {mediaUrls.length > 1 && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Previous image"
                onClick={scrollPrev}
                className="fixed left-3 top-1/2 z-[60] h-10 w-10 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80 hover:text-white"
              >
                <ChevronLeft className="h-6 w-6" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Next image"
                onClick={scrollNext}
                className="fixed right-3 top-1/2 z-[60] h-10 w-10 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80 hover:text-white"
              >
                <ChevronRight className="h-6 w-6" />
              </Button>

              <div className="fixed bottom-6 left-0 right-0 z-[60] flex justify-center gap-2">
                {scrollSnaps.map((_, index) => (
                  <button
                    key={index}
                    type="button"
                    aria-label={`Go to image ${index + 1}`}
                    className={cn(
                      "w-2.5 h-2.5 rounded-full bg-white/40 transition-colors",
                      index === selectedIndex && "bg-white"
                    )}
                    onClick={() => scrollTo(index)}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default MediaCarouselDialog;