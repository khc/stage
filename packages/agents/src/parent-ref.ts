import { AsyncLocalStorage } from "node:async_hooks";

import { z } from "zod";

// The A2A message metadata key under which the orchestrator names the task and session it is running
// in, so the gateway can record a delegated task as a sub-task of it.
export const A2A_PARENT_KEY = "stage:parent";

// The limit on the session id matches the one the service puts on a session id in a request.
export const parentRefSchema = z.object({
  taskId: z.uuid(),
  sessionId: z.string().min(1).max(1500),
});
export type ParentRef = z.infer<typeof parentRefSchema>;

// The task and session of the run in progress, set by the runtime so an agent running on a shared
// service host (`serve`) knows its parent reference without reading process.env.TASK_ID.
const runParent = new AsyncLocalStorage<ParentRef>();
export const runWithParent = <T>(parent: ParentRef, fn: () => T): T => runParent.run(parent, fn);
export const currentParent = (): ParentRef | undefined => runParent.getStore();
