import { Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/alert-dialog";
import { Button } from "@/components/button";
import { Spinner } from "@/components/spinner";

export type ConfirmDeleteState = {
  isPending: () => boolean;
  setPending: (next: boolean) => void;
  setError: (next: string | null) => void;
  setOpen: (next: boolean) => void;
  onDeleted: () => void;
};

export async function executeConfirmDelete(
  remove: () => Promise<unknown>,
  state: ConfirmDeleteState,
) {
  if (state.isPending()) return;
  state.setPending(true);
  state.setError(null);
  try {
    await remove();
    state.setOpen(false);
    state.onDeleted();
  } catch (err) {
    state.setError(err instanceof Error ? err.message : String(err));
  } finally {
    state.setPending(false);
  }
}

// A trash button that asks for confirmation before running `remove`.
export function ConfirmDelete({
  label,
  question,
  remove,
  onDeleted,
  variant = "ghost",
  size = "icon",
  disabled = false,
}: {
  label: string;
  question: string;
  remove: () => Promise<unknown>;
  onDeleted: () => void;
  variant?: "ghost" | "outline";
  size?: "icon" | "icon-xs" | "icon-sm";
  // For when the question cannot be answered yet, for instance while the numbers in it are loading.
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPendingState] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef(false);

  const setPending = (next: boolean) => {
    pendingRef.current = next;
    setPendingState(next);
  };

  const handleConfirm = () => {
    void executeConfirmDelete(remove, {
      isPending: () => pendingRef.current,
      setPending,
      setError,
      setOpen,
      onDeleted,
    });
  };

  return (
    <>
      <Button
        variant={variant}
        size={size}
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <Trash2 />
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setError(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{label}</AlertDialogTitle>
            <AlertDialogDescription role={error !== null ? "alert" : undefined}>
              {error !== null ? error : question}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={pending} onClick={handleConfirm}>
              {pending ? <Spinner /> : <Trash2 />}
              Delete
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
