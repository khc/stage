// Firestore collection names, shared by the agent runtime and the control service.
// `events` is a subcollection of `sessions`; the rest are top level.
export const collections = {
  agents: "agents",
  documents: "documents",
  events: "events",
  providers: "providers",
  sessions: "sessions",
  tasks: "tasks",
} as const;
