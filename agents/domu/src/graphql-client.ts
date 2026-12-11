import { createGraphqlClient, type GraphqlQueryToolDeps } from "@stage/tools/graphql-query";

// The domu server's GraphQL endpoint; its API key goes out only as the bearer token of the request.
export const domuGraphqlDeps = (
  env: Record<string, string | undefined> = process.env,
): GraphqlQueryToolDeps => ({
  getEndpoint: () => env.DOMU_GRAPHQL_URL,
  getHeaders: () => {
    const key = env.DOMU_GRAPHQL_API_KEY?.trim();
    return key ? { authorization: `Bearer ${key}` } : undefined;
  },
});

export const createDomuGraphqlClient = (env: Record<string, string | undefined> = process.env) =>
  createGraphqlClient(domuGraphqlDeps(env));
