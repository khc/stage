import { Brain } from "lucide-react";

import { PillSelectTrigger } from "@stage/ui/blocks/pill-select-trigger";
import { Select, SelectContent, SelectItem, SelectValue } from "@stage/ui/components/select";
import { EFFORT_CHOICES, type Effort } from "@/lib/reasoning-effort";

const DEFAULT = "default";
const ITEMS = [{ value: DEFAULT, label: "Default" }, ...EFFORT_CHOICES];

// Chooses the reasoning effort of one message. "Default" sends none, so the provider's own applies.
export function ReasoningEffortPicker({
  value,
  onChange,
  disabled = false,
}: {
  value?: Effort;
  onChange: (next?: Effort) => void;
  disabled?: boolean;
}) {
  return (
    <Select
      value={value ?? DEFAULT}
      items={ITEMS}
      disabled={disabled}
      onValueChange={(next) => onChange(EFFORT_CHOICES.find((o) => o.value === next)?.value)}
    >
      <PillSelectTrigger
        aria-label="Reasoning effort"
        title="Reasoning effort for this message. Default uses the provider's setting. Models that do not support it can fail."
      >
        <Brain aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <SelectValue />
      </PillSelectTrigger>
      <SelectContent align="start">
        {ITEMS.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
