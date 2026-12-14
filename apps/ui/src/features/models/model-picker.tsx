import { Cpu } from "lucide-react";
import { Fragment, useState } from "react";

import { PillSelectTrigger } from "@stage/ui/blocks/pill-select-trigger";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@stage/ui/components/alert-dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@stage/ui/components/select";
import type { ModelRef } from "@/lib/api";
import { modelKey, needsSwitchConfirmation, type ModelOption } from "@/lib/models";
import { groupOptions } from "@/lib/select-groups";
import { cn } from "@stage/ui/utils";

const NONE = "__none";

// What the switch warning says; kept apart from the dialog so it can be tested without a portal.
export const switchModelCopy = (from: string, to: string) => ({
  title: "Switch model?",
  body: `The whole conversation so far is sent to the new model with your next message. It does not share the cached context of ${from}, and it counts tokens differently, so that message can use many more input tokens and cost more. The longer the conversation, the bigger the difference.`,
  keep: `Keep ${from}`,
  switch: `Switch to ${to}`,
});

export function SwitchModelDialog({
  open,
  from,
  to,
  onKeep,
  onSwitch,
}: {
  open: boolean;
  from: string;
  to: string;
  onKeep: () => void;
  onSwitch: () => void;
}) {
  const copy = switchModelCopy(from, to);
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onKeep()}>
      {/* The model names are long: the column must not grow to the buttons' width, and the buttons stack and wrap. */}
      <AlertDialogContent className="grid-cols-[minmax(0,1fr)] data-[size=default]:sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-col sm:flex-col">
          {/* Switching costs more tokens, so keeping the model is the prominent choice. */}
          <AlertDialogCancel variant="default" className="h-auto py-1.5 whitespace-normal">
            {copy.keep}
          </AlertDialogCancel>
          <AlertDialogAction
            variant="ghost"
            className="h-auto bg-foreground/10 py-1.5 whitespace-normal text-foreground/80 hover:bg-foreground/15 hover:text-foreground"
            onClick={onSwitch}
          >
            {copy.switch}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// Chooses the model of a task or a message. "Job default" means no model is chosen. In a session
// that has messages, a change is held until the user confirms the token-usage warning.
export function ModelPicker({
  options,
  value,
  onChange,
  disabled = false,
  hasHistory = false,
  compact = false,
  id,
}: {
  options: ModelOption[];
  value?: ModelRef;
  onChange: (next?: ModelRef) => void;
  disabled?: boolean;
  hasHistory?: boolean;
  // The small pill used beside the message box, instead of a full-width field.
  compact?: boolean;
  id?: string;
}) {
  const [held, setHeld] = useState<{ next?: ModelRef } | null>(null);
  const label = (ref?: ModelRef) =>
    ref
      ? (options.find((o) => modelKey(o.ref) === modelKey(ref))?.label ?? ref.model)
      : "Job default";
  const empty = options.length === 0;
  const Trigger = compact ? PillSelectTrigger : SelectTrigger;

  const choose = (key: string | null) => {
    const next =
      !key || key === NONE ? undefined : options.find((o) => modelKey(o.ref) === key)?.ref;
    if (needsSwitchConfirmation(hasHistory, value, next)) setHeld({ next });
    else onChange(next);
  };

  return (
    <>
      <Select
        value={value ? modelKey(value) : NONE}
        disabled={disabled || empty}
        items={[
          { value: NONE, label: "Job default" },
          ...options.map((o) => ({ value: modelKey(o.ref), label: o.label })),
        ]}
        onValueChange={choose}
      >
        <Trigger
          id={id}
          aria-label="Model"
          title={empty ? "Add a model in Settings → Providers" : "Model for this message"}
          className={cn(!compact && "w-full")}
        >
          <Cpu aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <SelectValue>{empty ? "No models" : label(value)}</SelectValue>
        </Trigger>
        <SelectContent align="start" className="min-w-72">
          <SelectItem value={NONE}>Job default</SelectItem>
          {groupOptions(options, (o) => o.provider).map((group) => (
            <Fragment key={group.label}>
              <SelectSeparator />
              <SelectGroup>
                <SelectLabel>{group.label}</SelectLabel>
                {group.options.map((o) => (
                  <SelectItem key={modelKey(o.ref)} value={modelKey(o.ref)}>
                    {o.ref.model}
                  </SelectItem>
                ))}
              </SelectGroup>
            </Fragment>
          ))}
        </SelectContent>
      </Select>
      <SwitchModelDialog
        open={held !== null}
        from={label(value)}
        to={held ? label(held.next) : ""}
        onKeep={() => setHeld(null)}
        onSwitch={() => {
          if (held) onChange(held.next);
          setHeld(null);
        }}
      />
    </>
  );
}
