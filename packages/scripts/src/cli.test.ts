import { afterEach, expect, spyOn, test } from "bun:test";

import { rejectInput, rejectUnknownFlags } from "./cli";

afterEach(() => {
  process.exitCode = 0;
});

test("rejectUnknownFlags accepts allowed flags, values and the =value form", () => {
  expect(() =>
    rejectUnknownFlags(
      ["--only", "terc", "--out=x", "--no-data", "positional"],
      ["--only", "--out", "--no-data"],
    ),
  ).not.toThrow();
});

test("rejectUnknownFlags names the first flag that is not allowed", () => {
  expect(() => rejectUnknownFlags(["--only", "terc", "--bogus"], ["--only"])).toThrow(
    "Unknown option: --bogus",
  );
  expect(() => rejectUnknownFlags(["-x"], [])).toThrow("Unknown option: -x");
});

test("rejectInput returns the value of a passing check", () => {
  expect(rejectInput(() => 42)).toBe(42);
});

test("rejectInput prints one line and exits 1 when the check throws", () => {
  const error = spyOn(console, "error").mockImplementation(() => {});
  const exit = spyOn(process, "exit").mockImplementation((() => {
    throw new Error("exit");
  }) as never);
  expect(() =>
    rejectInput(() => {
      throw new Error("bad input");
    }),
  ).toThrow("exit");
  expect(error).toHaveBeenCalledWith("error: bad input");
  expect(exit).toHaveBeenCalledWith(1);
  error.mockRestore();
  exit.mockRestore();
});
