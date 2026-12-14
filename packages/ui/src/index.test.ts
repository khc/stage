import { expect, test } from "bun:test";

import { Empty as StateEmpty } from "./blocks/states";
import { Empty as PrimitiveEmpty } from "./components/empty";
import {
  Card,
  CardBlock,
  CardIcon,
  ConfirmDelete,
  Empty,
  EmptyState,
  Sidebar,
  SortHeader,
  Table,
  TablePagination,
  ThemeProvider,
  Toaster,
  cn,
  toast,
  useIsMobile,
} from "./index";

test("root barrel exports primitives, blocks, theme, hooks, and utils without Empty collision", () => {
  expect(Empty).toBe(PrimitiveEmpty);
  expect(EmptyState).toBe(StateEmpty);
  expect(Empty).not.toBe(EmptyState);

  for (const symbol of [
    Card,
    CardBlock,
    CardIcon,
    Table,
    Sidebar,
    SortHeader,
    TablePagination,
    ConfirmDelete,
    ThemeProvider,
    Toaster,
    toast,
    useIsMobile,
    cn,
  ]) {
    expect(symbol).toBeDefined();
  }
});
