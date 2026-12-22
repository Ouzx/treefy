import type { ComponentChildren } from "preact";
import { useErrorBoundary, useLayoutEffect } from "preact/hooks";

/**
 * What it holds, or `instead` with why, once that fails to draw: the page around it stays as it was. The error goes on to the
 * window, where any other is heard, and what it holds is tried again once `of`, what it draws, is another.
 */
export function Guard({
  of,
  instead,
  children,
}: {
  of?: unknown;
  instead: (why: string) => ComponentChildren;
  children: ComponentChildren;
}) {
  const [failed, again] = useErrorBoundary((e) => reportError(e)) as [
    unknown,
    () => void,
  ];
  useLayoutEffect(() => {
    if (failed) {
      again();
    }
  }, [of]);
  return (
    <>
      {failed
        ? instead(failed instanceof Error ? failed.message : String(failed))
        : children}
    </>
  );
}
