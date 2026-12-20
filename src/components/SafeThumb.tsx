import { useState, useEffect } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";

interface SafeThumbProps {
  src: string | null | undefined;
  alt?: string;
  className?: string;
  iconClassName?: string;
}

/** Thumbnail image that gracefully falls back to a placeholder icon if broken. */
export function SafeThumb({ src, alt = "", className, iconClassName }: SafeThumbProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return <Sparkles className={cn("w-4 h-4 text-muted-foreground", iconClassName)} />;
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("w-full h-full object-cover", className)}
    />
  );
}
