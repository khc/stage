import { cn } from "cn";
import type { ComponentProps } from "react";

import { Card as CardPrimitive } from "@/components/card";

import { layerCard, surface } from "./surface";

// A Card on the app's surface, composed from the Card parts like the primitive.
// `interactive` marks a card its parent makes a link: it gets a hover fill.
// `layered` sits it on a LayerFooter: put the LayerFooter right after it.
export function Card({
  className,
  interactive = false,
  layered = false,
  ...props
}: ComponentProps<typeof CardPrimitive> & { interactive?: boolean; layered?: boolean }) {
  return (
    <CardPrimitive
      className={cn(
        layered
          ? [layerCard, "[&>[data-slot=card-content]:last-child]:pb-(--card-spacing)"]
          : ["relative", surface],
        interactive && "transition-colors hover:bg-accent/30",
        className,
      )}
      {...props}
    />
  );
}

// The tinted tile in a card's top-right corner. `tone` sets its fill and its icon colour.
export function CardIcon({ tone, className, ...props }: ComponentProps<"span"> & { tone: string }) {
  return (
    <span
      data-slot="card-icon"
      className={cn(
        "absolute top-4 right-4 grid size-9 place-items-center rounded-lg [&_svg]:size-4",
        tone,
        className,
      )}
      {...props}
    />
  );
}
