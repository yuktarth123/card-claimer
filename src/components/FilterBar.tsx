import type { ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onToggle: () => void;
  /** Shows a dot on the Filters button when any filter is active. */
  hasActive: boolean;
  /** The sort <Select>; always visible, never hidden inside the filter panel. */
  sort: ReactNode;
  /** The filter controls (selects + toggle buttons + clear). */
  children: ReactNode;
}

/**
 * Shared filter/sort layout for every listing page.
 * Phone: one row with [Filters] [Sort] at equal width, and a tidy two-column
 * panel underneath when opened (every control the same width and height).
 * md+: a single wrapping row with the sort pinned to the right.
 */
export function FilterBar({ open, onToggle, hasActive, sort, children }: Props) {
  return (
    <div className="mb-4 flex flex-col gap-2 md:mb-5 md:flex-row md:flex-wrap md:items-center">
      <div className="flex gap-2 md:contents">
        <Button
          type="button"
          variant="outline"
          onClick={onToggle}
          aria-expanded={open}
          className={cn("h-10 flex-none justify-center px-4 md:hidden", open && "border-primary/60 text-primary")}
        >
          <SlidersHorizontal className="mr-1.5 h-4 w-4" />
          Filters
          {hasActive && <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-primary" />}
        </Button>
        <div className="min-w-0 flex-1 md:order-last md:ml-auto md:w-[180px] md:flex-none">{sort}</div>
      </div>
      <div
        className={cn(
          "grid-cols-2 gap-2 md:contents [&>button]:h-10 [&>button:not([role=combobox])]:w-full md:[&>button:not([role=combobox])]:w-auto",
          open ? "grid" : "hidden md:contents"
        )}
      >
        {children}
      </div>
    </div>
  );
}
