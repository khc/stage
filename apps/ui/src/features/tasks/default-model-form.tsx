import { PaneSectionHeader } from "@stage/ui/blocks/pane";
import { Button } from "@stage/ui/components/button";
import { Spinner } from "@stage/ui/components/spinner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { toast } from "sonner";

import { ModelChoicePickers, useModelChoice } from "@/features/models/model-choice";
import { api, type ModelRef } from "@/lib/api";

// Edits the model, with its reasoning effort, that runs and new sessions of a task start on.
export function DefaultModelForm({
  taskId,
  defaultModel,
}: {
  taskId: string;
  defaultModel?: ModelRef;
}) {
  const client = useQueryClient();
  const choice = useModelChoice(`${taskId}:default`, [defaultModel]);
  const save = useMutation({
    // Job default is no model: the stored default is removed.
    mutationFn: () => api.updateTask(taskId, { defaultModel: choice.ref ?? null }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["task", taskId] });
      void client.invalidateQueries({ queryKey: ["tasks"] });
      toast.success("Default model saved");
    },
  });
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <PaneSectionHeader
        title="Default model"
        description="Runs and new sessions of this task start on this model and reasoning effort. Job default uses the job's own model."
      />
      {choice.options.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <ModelChoicePickers choice={choice} disabled={save.isPending} />
          <Button type="submit" size="sm" disabled={save.isPending}>
            {save.isPending ? <Spinner /> : <Save />}
            Save
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          No models are switched on yet. Add some in Settings → Providers.
        </p>
      )}
      {save.isError && (
        <p className="text-xs text-destructive" role="alert">
          {save.error.message}
        </p>
      )}
    </form>
  );
}
