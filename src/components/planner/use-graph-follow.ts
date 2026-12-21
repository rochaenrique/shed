import { useReactFlow } from "@xyflow/react";
import { useEffect, useRef, type RefObject } from "react";
import { revealViewport, type Viewport } from "@/lib/graph-follow";

const MOVE_MS = 150;

/**
 * Makes the graph follow the selection (lib/graph-follow.ts): when `selected` changes and the setting is on, the
 * viewport moves to show that node, if it isn't already in view. Only the selection triggers it, never an edit or
 * a re-layout, so the view stays where the user left it otherwise. The returned `reveal(id)` does the same for the
 * keyboard's cursor, always (arrows must show where they went).
 */
export function useGraphFollow(selected: string | null, follows: boolean, panel: RefObject<HTMLElement | null>, isGroup: (id: string) => boolean) {
  const { getViewport, setViewport, getInternalNode } = useReactFlow();

  // where a pan in flight ends, so a second reveal during it starts from there, not from halfway
  const pending = useRef<{ view: Viewport; until: number } | null>(null);

  const reveal = (id: string) => {
    const n = getInternalNode(id);
    const box = panel.current?.getBoundingClientRect();
    if (!n || !box) return;
    const next = revealViewport(
      pending.current && performance.now() < pending.current.until ? pending.current.view : getViewport(),
      { width: box.width, height: box.height },
      { x: n.internals.positionAbsolute.x, y: n.internals.positionAbsolute.y, width: n.measured.width ?? n.width ?? 0, height: n.measured.height ?? n.height ?? 0 },
      { frame: isGroup(id) },
    );
    if (next) {
      pending.current = { view: next, until: performance.now() + MOVE_MS };
      void setViewport(next, { duration: MOVE_MS });
    }
  };

  useEffect(() => {
    if (follows && selected) reveal(selected);
    // only a new selection (or turning the setting on) moves the view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, follows]);

  return reveal;
}
