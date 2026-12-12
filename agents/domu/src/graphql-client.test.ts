import { expect, test } from "bun:test";

import { createDomuGraphqlClient, domuGraphqlDeps } from "./graphql-client";

test("the shared deps read the URL and send the trimmed key as a bearer token, or no headers", () => {
  const env = { DOMU_GRAPHQL_URL: "http://domu.test/g", DOMU_GRAPHQL_API_KEY: " k " };
  const deps = domuGraphqlDeps(env);

  expect(deps.getEndpoint()).toBe("http://domu.test/g");
  expect(deps.getHeaders?.()).toEqual({ authorization: "Bearer k" });
  expect(
    domuGraphqlDeps({ DOMU_GRAPHQL_URL: env.DOMU_GRAPHQL_URL }).getHeaders?.(),
  ).toBeUndefined();
});

test("is not configured without a URL", async () => {
  expect(await createDomuGraphqlClient({})("{ __typename }")).toEqual({
    error: "graphql_not_configured",
  });
});

test("posts to the configured URL, with the key as a bearer token when set", async () => {
  const realFetch = globalThis.fetch;
  const requests: Request[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    requests.push(new Request(url, init));
    return Response.json({ data: { ok: true } });
  }) as unknown as typeof fetch;
  try {
    const env = { DOMU_GRAPHQL_URL: "http://domu.test/api/graphql", DOMU_GRAPHQL_API_KEY: " k1 " };
    expect(await createDomuGraphqlClient(env)("{ __typename }")).toEqual({ data: { ok: true } });
    await createDomuGraphqlClient({ DOMU_GRAPHQL_URL: env.DOMU_GRAPHQL_URL })("{ __typename }");
  } finally {
    globalThis.fetch = realFetch;
  }

  expect(requests[0]?.url).toBe("http://domu.test/api/graphql");
  expect(requests[0]?.headers.get("authorization")).toBe("Bearer k1");
  expect(requests[1]?.headers.get("authorization")).toBeNull();
});
