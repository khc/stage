import { expect, test } from "bun:test";

import { devUiAliases, toAliasList } from "./vite";

test("toAliasList turns an alias object into a list and keeps a list as it is", () => {
  expect(toAliasList(undefined)).toEqual([]);
  expect(toAliasList({ react: "preact" })).toEqual([{ find: "react", replacement: "preact" }]);
  const list = [{ find: /^a$/, replacement: "b" }];
  expect(toAliasList(list)).toBe(list);
});

test("devUiAliases send every @stage/ui subpath to the source", () => {
  const resolve = (id: string) => {
    const alias = devUiAliases.find(({ find }) => (find as RegExp).test(id));
    return alias && id.replace(alias.find as RegExp, alias.replacement);
  };
  expect(resolve("@stage/ui/components/card")).toEndWith("/src/components/card");
  expect(resolve("@stage/ui/theme/styles.css")).toEndWith("/src/theme/styles.css");
  expect(resolve("@stage/ui")).toEndWith("/src/index.ts");
  expect(resolve("@stage/ui/utils")).toEndWith("/src/lib/utils.ts");
});
