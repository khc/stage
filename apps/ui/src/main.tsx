import { TooltipProvider } from "@stage/ui/components/tooltip";
import { ThemeProvider } from "@stage/ui/theme";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";

// oxlint-disable-next-line import/no-unassigned-import -- the stylesheet is a side-effect import
import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { pollUnlessLive } from "./lib/platform-events";
import { router } from "./router";

const client = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 5_000,
      refetchInterval: pollUnlessLive,
      refetchOnWindowFocus: true,
    },
    mutations: { retry: false },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
