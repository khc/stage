import type { ComponentProps, ReactNode } from "react";

import { IdLine } from "@/components/states";
import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export const paneBody = "flex flex-col gap-4 overflow-y-auto px-6 py-5";

// Header shared by the task and job panes: icon tile, title, id and an action row.
export function PaneHeader({
  icon,
  title,
  id,
  children,
}: {
  icon: ReactNode;
  title: ReactNode;
  id?: string;
  children?: ReactNode;
}) {
  return (
    <header>
      <div className="flex items-center gap-4 pt-5 pr-14 pb-4 pl-6">
        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary ring-1 ring-primary/15 [&_svg]:size-6">
          {icon}
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <SheetTitle className="line-clamp-2 text-lg font-medium">{title}</SheetTitle>
          {id && <IdLine value={id} />}
        </div>
      </div>
      <div className="mx-6 border-t" />
      {children && (
        <SheetDescription
          render={<div />}
          className="flex flex-wrap items-center gap-2 px-6 py-4 text-foreground"
        >
          {children}
        </SheetDescription>
      )}
    </header>
  );
}

export const PaneTabsList = ({ className, ...props }: ComponentProps<typeof TabsList>) => (
  <TabsList
    variant="line"
    className={cn("h-11 w-full justify-start gap-4 rounded-none border-b p-0 px-6", className)}
    {...props}
  />
);

export const PaneTab = ({ className, ...props }: ComponentProps<typeof TabsTrigger>) => (
  <TabsTrigger
    className={cn(
      "h-full flex-none px-1 pb-1 after:bg-primary group-data-horizontal/tabs:after:bottom-[-1px] data-active:text-primary",
      className,
    )}
    {...props}
  />
);

export const TabCount = ({ children }: { children: ReactNode }) => (
  <span className="rounded-full bg-primary/10 px-1.5 text-xs font-medium text-primary">
    {children}
  </span>
);

// Consistent bold title + muted detail line + right action shared by every tab inside a pane.
export function PaneSectionHeader({
  title,
  description,
  action,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-2", className)}>
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {description && <div className="mt-0.5 text-xs text-muted-foreground">{description}</div>}
      </div>
      {/* Never wider than the header, so an action row that wraps stays inside it. */}
      {action && <div className="flex max-w-full shrink-0 items-center gap-1">{action}</div>}
    </div>
  );
}
