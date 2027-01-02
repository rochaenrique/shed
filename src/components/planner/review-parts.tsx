"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { scrollerOf } from "@/lib/windowed";
import { cn } from "@/lib/utils";
import { runCommand } from "@/logic/commands";
import { barAt, foldPart, type PartAt, type PartLine } from "@/logic/review-parts";
import { REVIEW_PARTS, sectionName, type ReviewPartId, type ReviewSection } from "@/logic/review-sections";
import { useRoving } from "./roving";

/**
 * Review's four parts on the page (user, 2 Jan 2027: the layout "Bar"; DESIGN §8.5): the bar on top, whose pieces fill
 * as you go down, and a part's frame, with its sections as tiles in one column or two.
 */
const colour = (id: ReviewPartId) => ({ "--part": `var(--part-${id})` }) as CSSProperties;
const partIn = (view: HTMLElement | null, id: ReviewPartId) => view?.querySelector<HTMLElement>(`[data-part="${id}"]`) ?? null;

/**
 * The bar. What it shows of the scrolling is written on its own elements, never kept as state: nothing is rendered
 * while you scroll. `there`: the sections each part has now; `children`: what stays on top beside it (Find).
 */
export function PartsBar({ view, there, children }: { view: RefObject<HTMLElement | null>; there: Record<ReviewPartId, ReviewSection[]>; children: ReactNode }) {
  const top = useRef<HTMLDivElement>(null);
  const pieces = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReviewPartId | null>(null);
  const opening = useRef<ReturnType<typeof setTimeout>>(undefined);
  useRoving(pieces);

  useEffect(() => {
    const root = view.current;
    const head = top.current;
    if (!root || !head) return;
    const pieces = REVIEW_PARTS.map((p) => head.querySelector<HTMLElement>(`[data-piece="${p.id}"]`)!);
    let box: HTMLElement | null = null;
    let frame = 0;
    // where things are, until something changes size: a scroll only reads how far down it is
    let page: { parts: (PartAt | null)[]; most: number; height: number } | null = null;
    const measure = () => {
      if (!box?.contains(root)) {
        box?.style.removeProperty("scroll-padding-top");
        box = scrollerOf(root, "y");
      }
      const h = head.offsetHeight;
      const from = box.getBoundingClientRect().top + h - box.scrollTop;
      const parts = REVIEW_PARTS.map((p) => {
        const r = partIn(root, p.id)?.getBoundingClientRect();
        return r ? { top: r.top - from, height: r.height } : null;
      });
      page = { parts, most: box.scrollHeight - box.clientHeight, height: box.clientHeight - h };
      // what is scrolled to stays clear of the bar
      const pad = `${h + 8}px`;
      if (box.style.scrollPaddingTop !== pad) box.style.scrollPaddingTop = pad;
    };
    const fills = pieces.map(() => "");
    let reads = -1;
    const place = () => {
      frame = 0;
      if (!page) measure();
      const scrolled = box!.scrollTop;
      const parts = page!.parts.map((p) => p && { top: p.top - scrolled, height: p.height });
      const now = barAt(parts, { scrolled, most: page!.most, height: page!.height });
      // gone to by the bar, a command or the keys: it is the one being read while its head is in sight, also where the page ends too soon to bring it to the top
      const on = document.activeElement?.closest("[data-part-head]")?.closest<HTMLElement>("[data-part]")?.dataset.part;
      const gone = on ? REVIEW_PARTS.findIndex((p, i) => p.id === on && !!parts[i] && parts[i]!.top > -24 && parts[i]!.top < page!.height) : -1;
      pieces.forEach((el, i) => {
        const fill = now.fill[i].toFixed(3);
        if (fills[i] !== fill) el.style.setProperty("--fill", (fills[i] = fill));
      });
      const at = gone < 0 ? now.at : gone;
      if (at === reads) return;
      pieces[reads]?.removeAttribute("aria-current");
      pieces[at]?.setAttribute("aria-current", "true");
      reads = at;
    };
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    const resized = () => {
      page = null;
      soon();
    };
    // (the panel it scrolls in can change: a tab moved to another)
    const scrolled = (e: Event) => {
      if ((e.target as Node).contains(root)) soon();
    };
    document.addEventListener("scroll", scrolled, { capture: true, passive: true });
    root.addEventListener("focusin", soon);
    const size = new ResizeObserver(resized);
    size.observe(root);
    size.observe(head);
    place();
    return () => {
      document.removeEventListener("scroll", scrolled, { capture: true });
      root.removeEventListener("focusin", soon);
      size.disconnect();
      cancelAnimationFrame(frame);
      box?.style.removeProperty("scroll-padding-top");
    };
  }, [view]);

  const wait = (then: () => void, ms: number) => {
    clearTimeout(opening.current);
    opening.current = setTimeout(then, ms);
  };
  useEffect(() => () => clearTimeout(opening.current), []);
  const go = (id: ReviewPartId) => {
    const el = partIn(view.current, id);
    el?.scrollIntoView({ block: "start" });
    el?.querySelector<HTMLElement>("[data-part-head] button")?.focus({ preventScroll: true });
  };

  return (
    <div ref={top} className="sticky top-0 z-20 flex flex-col gap-1 border-b bg-background px-2 py-1.5 @3xl:flex-row @3xl:items-start">
      <div ref={pieces} role="toolbar" aria-label="Parts of Review" className="grid min-w-0 flex-1 grid-cols-4 gap-0.5">
        {REVIEW_PARTS.map((p, i) => (
          <div
            key={p.id}
            className="relative min-w-0"
            style={colour(p.id)}
            onPointerEnter={(e) => e.pointerType === "mouse" && wait(() => setOpen(p.id), 180)}
            onPointerLeave={(e) => e.pointerType === "mouse" && wait(() => setOpen((o) => (o === p.id ? null : o)), 120)}
            onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen((o) => (o === p.id ? null : o))}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || open !== p.id) return;
              e.stopPropagation();
              setOpen(null);
              e.currentTarget.querySelector<HTMLElement>("[data-piece]")?.focus();
            }}
          >
            <button
              type="button"
              data-piece={p.id}
              disabled={!there[p.id].length}
              aria-label={p.name}
              aria-expanded={open === p.id}
              title={`${p.name}. Again: its sections`}
              className="relative h-7 w-full truncate bg-(--part)/10 px-1 text-xs text-foreground/85 hover:text-foreground disabled:opacity-40 aria-[current]:font-bold aria-[current]:text-foreground @sm:px-2"
              onClick={(e) => {
                clearTimeout(opening.current);
                // the one you are in: its sections
                if (e.currentTarget.hasAttribute("aria-current")) return setOpen(open === p.id && !e.currentTarget.parentElement!.matches(":hover") ? null : p.id);
                setOpen(null);
                go(p.id);
              }}
            >
              {/* how far its part was gone down: a transform, which repaints nothing */}
              <span aria-hidden data-fill className="absolute inset-0 origin-left scale-x-(--fill) border-b-2 border-(--part) bg-(--part)/25 will-change-transform" />
              <span className="relative @lg:hidden">{p.short}</span>
              <span className="relative hidden @lg:inline">{p.name}</span>
            </button>
            {open === p.id && there[p.id].length > 0 && (
              <ul data-keylist aria-label={`Sections of ${p.name}`} className={cn("absolute top-full z-30 flex w-max max-w-72 min-w-full flex-col border border-input bg-popover p-1", i > 1 ? "right-0" : "left-0")}>
                {there[p.id].map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      className="w-full rounded-xs border-l-2 border-(--part) px-2 py-1 text-left text-xs hover:bg-accent focus-visible:bg-accent"
                      onClick={() => {
                        setOpen(null);
                        runCommand(`review-${s}`);
                      }}
                    >
                      {sectionName(s)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      <div className="min-w-0 @3xl:w-80">{children}</div>
    </div>
  );
}

/**
 * One part: its coloured line, its name (pressed, it folds), which days it is about and the line it begins with.
 * `head` stays when it is folded. `tiles`: the sections, and `second` the one the second column begins with.
 */
export function PartFrame({ id, line, days, folded, head, tiles, second, children }: { id: ReviewPartId; line?: PartLine; days: ReactNode; folded: boolean; head?: ReactNode; tiles: ReactNode[]; second: number; children?: ReactNode }) {
  const part = REVIEW_PARTS.find((p) => p.id === id)!;
  return (
    <article data-part={id} data-catchup={`part-${id}`} aria-label={part.name} style={colour(id)} className="border-t-3 border-(--part)">
      <header data-part-head className="flex flex-col gap-1 px-3 pt-2.5 pb-2.5">
        <div data-keylist className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h2 className="text-xl font-bold text-(--part)">
            <button type="button" aria-expanded={!folded} title={folded ? "Open it" : "Fold it: it stays so"} onClick={() => foldPart(id)} className="flex items-center gap-1.5 text-left hover:underline">
              <ChevronRight aria-hidden className={cn("size-4 shrink-0 transition-transform", !folded && "rotate-90")} />
              {part.name}
            </button>
          </h2>
        </div>
        {line && (
          <p data-testid={`part-line-${id}`} className={cn("text-sm", line.warn && "text-(--part-decide)")}>
            {line.text}
          </p>
        )}
        <p className="text-xs text-muted-foreground">{days}</p>
        {head}
      </header>
      {!folded && (
        <div className="px-2 pb-4">
          {/* two columns of their own (not the browser's, which are laid out several times over): a row that opens moves only what is under it */}
          <div className="grid grid-cols-1 gap-x-2 @3xl:grid-cols-2">
            <div className="min-w-0">{tiles.slice(0, second)}</div>
            <div className="min-w-0">{tiles.slice(second)}</div>
          </div>
          {children}
        </div>
      )}
    </article>
  );
}
