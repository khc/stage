import { expect, test } from "bun:test";

import { EFFORT_CHOICES } from "./reasoning-effort";

test("the efforts are listed in order, with the labels the provider dialog shows", () => {
  expect(EFFORT_CHOICES).toEqual([
    { value: "none", label: "None" },
    { value: "minimal", label: "Minimal" },
    { value: "low", label: "Low" },
    { value: "medium", label: "Medium" },
    { value: "high", label: "High" },
    { value: "xhigh", label: "Extra high" },
    { value: "max", label: "Max" },
  ]);
});
