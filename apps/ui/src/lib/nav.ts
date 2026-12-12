import { useMatch, useNavigate } from "@tanstack/react-router";

export const assistantLayoutId = "_assistant";

export function useIsAssistant() {
  return Boolean(
    useMatch({ from: `/${assistantLayoutId}`, shouldThrow: false, select: () => true }),
  );
}

// "New chat" is a button in the app's top bar, but the draft it discards lives in AssistantPage,
// so the button announces the request and the page clears itself.
export const NEW_CHAT_EVENT = "stage:new-chat";
export const requestNewChat = () => window.dispatchEvent(new Event(NEW_CHAT_EVENT));

type Search = Record<string, unknown>;

const keepSearch =
  (patch: Search = {}) =>
  (prev: Search) => ({ ...prev, ...patch });

// Open tasks, sessions, and jobs live in the path (/tasks/:taskId[/sessions/:sessionId], /jobs/:jobName); the create dialog is a search param.
export function useNav() {
  const navigate = useNavigate();
  const setSearch = (patch: Search) => navigate({ to: ".", search: keepSearch(patch) });
  return {
    openTask: (taskId: string) =>
      navigate({
        to: "/tasks/$taskId",
        params: { taskId },
        search: keepSearch(),
      }),
    openSession: (taskId: string, sessionId: string) =>
      navigate({
        to: "/tasks/$taskId/sessions/$sessionId",
        params: { taskId, sessionId },
        search: keepSearch(),
      }),
    closeSession: (taskId: string) =>
      navigate({
        to: "/tasks/$taskId",
        params: { taskId },
        search: keepSearch(),
      }),
    openAssistant: (chatId?: string) =>
      chatId
        ? navigate({
            to: "/assistant/$chatId",
            params: { chatId },
            search: keepSearch({ history: undefined }),
          })
        : navigate({ to: "/", search: keepSearch({ history: undefined }) }),
    openJob: (jobName: string) =>
      navigate({
        to: "/jobs/$jobName",
        params: { jobName },
        search: keepSearch(),
      }),
    openCreate: (forJob?: string) => setSearch({ new: true, for: forJob }),
    closeTask: () => navigate({ to: "/tasks", search: keepSearch() }),
    closeJob: () => navigate({ to: "/jobs", search: keepSearch() }),
    closeCreate: () => setSearch({ new: undefined, for: undefined }),
    openHistory: () => setSearch({ history: true }),
    closeHistory: () => setSearch({ history: undefined }),
  };
}
