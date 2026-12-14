import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { ConfirmDelete, executeConfirmDelete } from "./confirm-delete";

// The opening tag of the trash button that opens the dialog.
const trigger = (props: { disabled?: boolean }) =>
  /<button[^>]*aria-label="Delete task"[^>]*>/.exec(
    renderToStaticMarkup(
      <ConfirmDelete
        label="Delete task"
        question="Delete this task?"
        remove={async () => {}}
        onDeleted={() => {}}
        {...props}
      />,
    ),
  )?.[0] ?? "";

test("the delete button can be disabled without a QueryClientProvider", () => {
  expect(trigger({ disabled: true })).toContain('disabled=""');
});

test("the delete button is enabled by default without a QueryClientProvider", () => {
  expect(trigger({})).not.toContain('disabled=""');
});

test("executeConfirmDelete locks while pending, closes and calls onDeleted on success", async () => {
  let pending = false;
  let open = true;
  let error: string | null = "stale";
  let deleted = 0;
  let calls = 0;
  let resolveRemove!: () => void;

  const remove = () => {
    calls += 1;
    return new Promise<void>((resolve) => {
      resolveRemove = resolve;
    });
  };

  const state = {
    isPending: () => pending,
    setPending: (next: boolean) => {
      pending = next;
    },
    setError: (next: string | null) => {
      error = next;
    },
    setOpen: (next: boolean) => {
      open = next;
    },
    onDeleted: () => {
      deleted += 1;
    },
  };

  const first = executeConfirmDelete(remove, state);
  expect(pending).toBe(true);
  expect(error).toBeNull();

  // Re-entry while pending is ignored.
  await executeConfirmDelete(remove, state);
  expect(calls).toBe(1);

  resolveRemove();
  await first;

  expect(pending).toBe(false);
  expect(open).toBe(false);
  expect(deleted).toBe(1);
  expect(error).toBeNull();
});

test("executeConfirmDelete captures error message (including empty message) and keeps dialog open", async () => {
  const box = { pending: false, open: true, error: null as string | null, deleted: 0 };

  const state = {
    isPending: () => box.pending,
    setPending: (next: boolean) => {
      box.pending = next;
    },
    setError: (next: string | null) => {
      box.error = next;
    },
    setOpen: (next: boolean) => {
      box.open = next;
    },
    onDeleted: () => {
      box.deleted += 1;
    },
  };

  await executeConfirmDelete(async () => {
    throw new Error("boom");
  }, state);
  expect(box.pending).toBe(false);
  expect(box.open).toBe(true);
  expect(box.deleted).toBe(0);
  expect(box.error).toBe("boom");

  // Empty Error("") still produces a non-null error string so role="alert" is preserved.
  await executeConfirmDelete(async () => {
    throw new Error("");
  }, state);
  expect(box.error).toBe("");
});
