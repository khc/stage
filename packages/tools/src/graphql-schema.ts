import { FunctionTool } from "@google/adk";
import { z } from "zod";

import { createGraphqlClient, type GraphqlQueryToolDeps } from "./graphql-query";

const maxIntrospectionLength = 1_000_000;
const maxSchemaChars = 20_000;
const builtInScalars = new Set(["String", "Int", "Float", "Boolean", "ID"]);

const typeRef = "kind name ofType { kind name ofType { kind name ofType { kind name } } }";
const introspectionQuery = `query { __schema { queryType { name } types { kind name description possibleTypes { name } enumValues { name } inputFields { name type { ${typeRef} } } fields { name description args { name type { ${typeRef} } } type { ${typeRef} } } } } }`;

export type TypeRef = { kind: string; name?: string | null; ofType?: TypeRef | null };
const typeRefSchema: z.ZodType<TypeRef> = z.object({
  kind: z.string(),
  name: z.string().nullish(),
  ofType: z.lazy(() => typeRefSchema).nullish(),
});
const namedSchema = z.object({ name: z.string(), type: typeRefSchema });
const schemaTypeSchema = z.object({
  kind: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  possibleTypes: z.array(z.object({ name: z.string() })).nullish(),
  enumValues: z.array(z.object({ name: z.string() })).nullish(),
  inputFields: z.array(namedSchema).nullish(),
  fields: z
    .array(
      namedSchema.extend({
        description: z.string().nullish(),
        args: z.array(namedSchema).nullish(),
      }),
    )
    .nullish(),
});
const introspectionSchema = z.object({
  __schema: z.object({
    queryType: z.object({ name: z.string() }),
    types: z.array(schemaTypeSchema),
  }),
});
type SchemaType = z.infer<typeof schemaTypeSchema>;
export type Introspection = z.infer<typeof introspectionSchema>;

const ref = (type: TypeRef): string =>
  type.kind === "NON_NULL" && type.ofType
    ? `${ref(type.ofType)}!`
    : type.kind === "LIST" && type.ofType
      ? `[${ref(type.ofType)}]`
      : (type.name ?? "?");

const note = (description?: string | null, indent = "") =>
  description ? `${indent}# ${description.trim().split("\n")[0]}\n` : "";

const keyword: Record<string, string> = {
  OBJECT: "type",
  INTERFACE: "interface",
  INPUT_OBJECT: "input",
  ENUM: "enum",
  UNION: "union",
  SCALAR: "scalar",
};

const printType = (type: SchemaType): string => {
  const head = `${note(type.description)}${keyword[type.kind] ?? "type"} ${type.name}`;
  if (type.kind === "SCALAR") return head;
  if (type.kind === "UNION")
    return `${head} = ${(type.possibleTypes ?? []).map((t) => t.name).join(" | ")}`;
  const lines =
    type.kind === "ENUM"
      ? (type.enumValues ?? []).map((value) => `  ${value.name}`)
      : type.kind === "INPUT_OBJECT"
        ? (type.inputFields ?? []).map((field) => `  ${field.name}: ${ref(field.type)}`)
        : (type.fields ?? []).map((field) => {
            const args = field.args?.length
              ? `(${field.args.map((arg) => `${arg.name}: ${ref(arg.type)}`).join(", ")})`
              : "";
            return `${note(field.description, "  ")}  ${field.name}${args}: ${ref(field.type)}`;
          });
  return `${head} {\n${lines.join("\n")}\n}`;
};

// A compact SDL of the types asked for, or of the whole schema when it fits; a large schema answers with
// its root query type and the names of the rest, to be asked for in groups.
export const describeSchema = (introspection: Introspection, requested?: string[]) => {
  const { queryType, types } = introspection.__schema;
  const visible = types.filter(
    (type) => !type.name.startsWith("__") && !builtInScalars.has(type.name),
  );
  if (requested?.length) {
    const byName = new Map(visible.map((type) => [type.name, type]));
    const found = requested.flatMap((name) => byName.get(name) ?? []);
    const unknown = requested.filter((name) => !byName.has(name));
    return {
      schema: found.map(printType).join("\n\n"),
      ...(unknown.length && { unknown }),
    };
  }
  const whole = visible.map(printType).join("\n\n");
  if (whole.length <= maxSchemaChars) return { schema: whole };
  const root = visible.find((type) => type.name === queryType.name);
  return {
    schema: root ? printType(root) : "",
    otherTypes: visible.filter((type) => type !== root).map((type) => type.name),
    truncated: true,
  };
};

const argsSchema = z.object({
  types: z
    .array(z.string())
    .max(50)
    .optional()
    .describe("Names of the types to describe. Omit it to get the whole schema."),
});

export const createGraphqlSchemaTool = (deps: GraphqlQueryToolDeps) => {
  const client = createGraphqlClient({ ...deps, maxResponseLength: maxIntrospectionLength });
  return new FunctionTool({
    name: "graphql_schema",
    description:
      "Describes the GraphQL schema of the configured endpoint as compact SDL: types, fields with their arguments and types, enums and descriptions. Call it before writing a query, then query only fields it lists. Omit types for the whole schema; a large schema returns its root query type and the other type names, which you then ask for in a list.",
    parameters: argsSchema,
    execute: async ({ types }) => {
      const result = await client(introspectionQuery);
      const introspection = introspectionSchema.safeParse(result.data);
      if (introspection.success) return describeSchema(introspection.data, types);
      return result.errors || result.error ? result : { error: "graphql_unavailable" };
    },
  });
};
