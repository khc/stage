// A call the tool rejected or that failed: its result is an `{ error }` object. The error as text.
export const toolError = (response: unknown): string | undefined => {
  if (typeof response !== "object" || response === null || !("error" in response)) return undefined;
  const { error } = response as { error: unknown };
  return typeof error === "string" ? error : JSON.stringify(error);
};

export type WebSource = { url: string; title: string; host: string };

// The sources of a `search_web` result (`{ results: [{ title, url }] }`); only http and https links.
export const webSources = (response: unknown): WebSource[] => {
  const results = (response as { results?: unknown } | null | undefined)?.results;
  if (!Array.isArray(results)) return [];
  return results.flatMap((result: { url?: unknown; title?: unknown } | null): WebSource[] => {
    if (typeof result?.url !== "string") return [];
    const url = URL.parse(result.url);
    if (url?.protocol !== "http:" && url?.protocol !== "https:") return [];
    const title = typeof result.title === "string" && result.title ? result.title : url.hostname;
    return [{ url: result.url, title, host: url.hostname }];
  });
};
