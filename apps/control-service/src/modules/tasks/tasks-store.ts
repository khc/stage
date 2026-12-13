import { FieldValue, type Firestore } from "@google-cloud/firestore";
import { collections } from "@stage/agents/collections";
import { modelRefSchema, type ModelRef } from "@stage/agents/model-ref";
import {
  createGetTask,
  toContract,
  type GetTask,
  type TaskContract,
} from "@stage/agents/task-contract";

export type { TaskContract } from "@stage/agents/task-contract";

export type NewTask = {
  name: string;
  prompt: string;
  jobName: string;
  agentName?: string;
  defaultModel?: ModelRef;
  // Set by the A2A gateway for a task an agent delegated; stored only when both are given.
  parentTaskId?: string;
  parentSessionId?: string;
};

export type TasksStore = {
  create: (input: NewTask) => Promise<TaskContract & { name: string; jobName: string }>;
  list: () => Promise<TaskContract[]>;
  // The tasks that name this one as their parent.
  listChildren: (parentTaskId: string) => Promise<TaskContract[]>;
  get: GetTask;
  // Sets the task's default model, or removes it with null; the task as it now is, undefined when
  // there was no such task.
  setDefaultModel: (taskId: string, model: ModelRef | null) => Promise<TaskContract | undefined>;
  // False when there was no such task.
  delete: (taskId: string) => Promise<boolean>;
};

export const createTasksStore = (firestore: Pick<Firestore, "collection">): TasksStore => {
  const tasks = firestore.collection(collections.tasks);
  return {
    async create({
      name,
      prompt,
      jobName,
      agentName,
      defaultModel,
      parentTaskId,
      parentSessionId,
    }) {
      const contract = {
        taskId: crypto.randomUUID(),
        name,
        prompt,
        jobName,
        documents: [],
        ...(agentName !== undefined && { agentName }),
        ...(defaultModel !== undefined && { defaultModel }),
        ...(parentTaskId !== undefined &&
          parentSessionId !== undefined && { parentTaskId, parentSessionId }),
      };
      await tasks.doc(contract.taskId).create(contract);
      return contract;
    },
    async list() {
      return (await tasks.get()).docs.map(toContract);
    },
    async listChildren(parentTaskId) {
      return (await tasks.where("parentTaskId", "==", parentTaskId).get()).docs.map(toContract);
    },
    get: createGetTask(firestore),
    async setDefaultModel(taskId, model) {
      const ref = tasks.doc(taskId);
      if (!(await ref.get()).exists) return undefined;
      // Only the fields of a ref are stored: the caller's object may carry more than its schema checked.
      await ref.update({ defaultModel: model ? modelRefSchema.parse(model) : FieldValue.delete() });
      return toContract(await ref.get());
    },
    async delete(taskId) {
      const ref = tasks.doc(taskId);
      if (!(await ref.get()).exists) return false;
      await ref.delete();
      return true;
    },
  };
};
