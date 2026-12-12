import type { ReactNode } from "react";

// The fill, edge and shadow the sidebar, the prompt input and the cards share.
export const surface = "bg-sidebar shadow-sm ring-foreground/8";

// A Card that sits on top of a LayerFooter: the footer is tucked under its bottom edge, so the
// card's shadow falls on it. The card has no padding below its content.
export const layerCard = `relative z-10 pb-0 ${surface}`;

// The count, status or action line under a card, as the layer below it.
export function LayerFooter({ children }: { children: ReactNode }) {
  return (
    <div className="-mt-4 flex flex-wrap items-center justify-between gap-2 rounded-b-xl bg-black/3 px-4 pt-7 pb-3 text-xs text-muted-foreground ring-1 ring-foreground/8">
      {children}
    </div>
  );
}
