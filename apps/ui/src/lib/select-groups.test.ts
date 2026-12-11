import { expect, test } from "bun:test";

import { groupOptions } from "./select-groups";

test("groupOptions groups by key in the order the keys first appear", () => {
  const options = [
    { id: 1, group: "b" },
    { id: 2, group: "a" },
    { id: 3, group: "b" },
  ];
  expect(groupOptions(options, (option) => option.group)).toEqual([
    { label: "b", options: [options[0]!, options[2]!] },
    { label: "a", options: [options[1]!] },
  ]);
});

test("groupOptions of nothing is no groups", () => {
  expect(groupOptions([], () => "x")).toEqual([]);
});
