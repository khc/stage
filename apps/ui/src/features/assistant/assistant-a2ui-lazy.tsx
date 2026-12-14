import type { ActionPayload } from "@a2ui/web_core/v1_0";
import { Component, Suspense, lazy, type ReactNode } from "react";

import { ErrorBox, Loading } from "@stage/ui/blocks/states";

// A2UI and its renderer load only when a chat shows a surface.
const A2uiSurfaces = lazy(() => import("./assistant-a2ui"));

// A surface the renderer cannot draw hides itself behind a message, not the chat: the stored result
// is replayed on every load. React has no hook for this, so it is a class.
export class A2uiBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <ErrorBox error={new Error("This interface could not be shown.")} />
    ) : (
      this.props.children
    );
  }
}

export function LazyA2uiSurfaces(props: {
  messages: readonly unknown[];
  own: readonly unknown[];
  onAction?: (action: ActionPayload) => void;
  running?: boolean;
}) {
  return (
    <A2uiBoundary>
      <Suspense fallback={<Loading label="Loading interface…" />}>
        <A2uiSurfaces {...props} />
      </Suspense>
    </A2uiBoundary>
  );
}
