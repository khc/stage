import { XIcon } from "lucide-react";
import {
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { Button } from "@/components/ui/button";
import { SheetClose, SheetContent } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const MIN_WIDTH = 420;
const STORAGE_KEY = "inspector-width";
const KEY_STEP = 24;

const clampWidth = (width: number) =>
  Math.round(Math.min(Math.max(width, MIN_WIDTH), Math.max(MIN_WIDTH, window.innerWidth * 0.9)));

const savedWidth = () => {
  try {
    const value = Number(localStorage.getItem(STORAGE_KEY));
    return value ? clampWidth(value) : undefined;
  } catch {
    return undefined;
  }
};

const saveWidth = (width: number) => {
  try {
    localStorage.setItem(STORAGE_KEY, String(width));
  } catch {
    // Storage can be unavailable; the width then lasts for this session only.
  }
};

const fromPointer = (e: PointerEvent) => clampWidth(window.innerWidth - e.clientX);

// A right-side sheet whose left edge can be dragged (or moved with the arrow keys).
export function ResizableSheetContent({
  className,
  style,
  children,
  label,
  ...props
}: ComponentProps<typeof SheetContent> & { label: string }) {
  const popupRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | undefined>(savedWidth);
  const [dragging, setDragging] = useState(false);
  const handle = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(true);
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (dragging) setWidth(fromPointer(e));
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      setDragging(false);
      const next = fromPointer(e);
      setWidth(next);
      saveWidth(next);
    },
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
      const step = e.key === "ArrowLeft" ? KEY_STEP : e.key === "ArrowRight" ? -KEY_STEP : 0;
      if (!step) return;
      e.preventDefault();
      const current = width ?? e.currentTarget.parentElement!.offsetWidth;
      const next = clampWidth(current + step);
      setWidth(next);
      saveWidth(next);
    },
  };
  const sheetStyle = width ? ({ ...style, "--sheet-width": `${width}px` } as CSSProperties) : style;
  return (
    <SheetContent
      ref={popupRef}
      initialFocus={popupRef}
      showCloseButton={false}
      className={cn(
        "outline-none data-[side=right]:w-full data-[side=right]:max-w-full data-[side=right]:sm:max-w-full data-[side=right]:md:w-(--sheet-width,48rem)",
        className,
      )}
      style={sheetStyle}
      {...props}
    >
      {children}
      <SheetClose
        data-slot="sheet-close"
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-5 right-6 text-muted-foreground hover:text-foreground max-md:size-10"
          />
        }
      >
        <XIcon />
        <span className="sr-only">Close</span>
      </SheetClose>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize ${label}`}
        tabIndex={0}
        data-dragging={dragging}
        className="absolute inset-y-0 left-0 z-10 hidden w-1.5 -translate-x-1/2 cursor-col-resize touch-none transition-colors hover:bg-primary/40 focus-visible:bg-primary/60 focus-visible:outline-none data-[dragging=true]:bg-primary/60 md:block"
        {...handle}
      />
    </SheetContent>
  );
}
