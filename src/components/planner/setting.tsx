"use client";

import { Search } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { litRows } from "@/logic/lit";
import { askedSetting, onAskedSetting, type Setting as Listed, setting, settingReached, settingsFound } from "@/logic/settings";
import type { Switch as Kept } from "@/logic/switches";
import { Lit, LitSearch, useLits } from "./lit";
import { useSwitch } from "./use-stores";

interface Box {
  /** what the search leaves; null: all */
  found: ReadonlySet<string> | null;
  /** the one that was gone to, with a ring around it until the keys leave it */
  at: string | null;
  leave: () => void;
}
const Around = createContext<Box>({ found: null, at: null, leave() {} });

const CONTROLS = 'input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [role="switch"]:not([aria-disabled="true"], [data-disabled]), button:not(:disabled, [data-info])';
/** The keys on a setting: on its control, else on itself (one that can't be changed now). */
function land(el: HTMLElement) {
  (el.querySelector<HTMLElement>(CONTROLS) ?? el).focus({ preventScroll: true });
  el.scrollIntoView({ block: "center" });
}

/** A place with settings: a search that narrows them, and what brings the keys to the one asked for (logic/settings.ts). */
export function SettingsBox({ where, className, head, children }: { where: Listed["where"]; className?: string; head?: ReactNode; children: (query: string) => ReactNode }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const asked = useSyncExternalStore(onAskedSetting, askedSetting, () => null);
  const [taken, setTaken] = useState<typeof asked>(null);
  if (asked !== taken) {
    setTaken(asked);
    if (asked?.where === where) {
      setQuery("");
      setAt(asked.id);
    }
  }
  useEffect(() => {
    if (asked?.where !== where) return;
    // once at once, and again after the palette's closing, which hands the focus back to where it was
    const go = () => {
      const el = asked.id && root.current?.querySelector<HTMLElement>(`[data-setting="${CSS.escape(asked.id)}"]`);
      if (el && !el.contains(document.activeElement)) land(el);
    };
    go();
    const again = setTimeout(() => (go(), settingReached(asked)), 250);
    return () => clearTimeout(again);
  }, [asked, where]);
  const found = settingsFound(query, where);
  const lits = useLits(() => litRows(query), [query]);
  return (
    <div ref={root} className={cn("flex flex-col gap-4", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {head}
        <label className="relative min-w-40 flex-1">
          <Search className="pointer-events-none absolute top-2 left-2 size-4 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                // the first Esc empties the search; the dialog closes with the next
                e.preventDefault();
                e.stopPropagation();
                setQuery("");
              } else if (e.key === "Enter" || e.key === "ArrowDown") {
                const el = [...(root.current?.querySelectorAll<HTMLElement>("[data-setting]") ?? [])][0];
                if (!el) return;
                e.preventDefault();
                land(el);
              }
            }}
            placeholder="Find a setting"
            aria-label="Find a setting"
            data-list-search="settings"
            className="h-8 pl-8"
          />
        </label>
      </div>
      <LitSearch by={lits}>
        <Around value={{ found, at, leave: () => askedSetting() || setAt(null) }}>{children(query)}</Around>
      </LitSearch>
    </div>
  );
}

/** Whether the search leaves any of these (with no search around, all show). */
export function useAnyShown(ids: string[]) {
  const { found } = useContext(Around);
  return !found || ids.some((id) => found.has(id));
}

/** One setting of the list (logic/settings.ts): hidden while a search doesn't match it, ringed when it was gone to. `part`: more of the one above. */
export function Setting({ id, part = false, className, children }: { id: string; part?: boolean; className?: string; children: ReactNode }) {
  const { found, at, leave } = useContext(Around);
  if (found && !found.has(id)) return null;
  return (
    <div
      data-setting={id}
      tabIndex={-1}
      className={cn("rounded-md outline-none", at === id && !part && "ring-2 ring-sky-400/80", className)}
      onBlur={(e) => at === id && !e.currentTarget.contains(e.relatedTarget) && document.hasFocus() && leave()}
    >
      {children}
    </div>
  );
}

/** A setting's name, as listed, with what a search matched lit up. */
export const SettingName = ({ id, className }: { id: string; className?: string }) => (
  <span className={className}>
    <Lit text={setting(id)?.name ?? id} />
  </span>
);

/** A name at the left and its control at the right. `under`: it belongs to the one above, which is off when `faint`. */
export function SettingRow({ id, under = false, faint = false, title, note, children }: { id: string; under?: boolean; faint?: boolean; title?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <Setting id={id} className={cn("px-1 py-1", under && "pl-4")}>
      <label className="flex items-center justify-between gap-3" title={title}>
        <SettingName id={id} className={cn("text-sm", faint && "text-muted-foreground")} />
        <span className="flex shrink-0 items-center gap-2">{children}</span>
      </label>
      {note}
    </Setting>
  );
}

export function SwitchRow({ id, of, title }: { id: string; of: Kept; title?: string }) {
  const on = useSwitch(of);
  return (
    <SettingRow id={id} title={title}>
      <Switch checked={on} onCheckedChange={of.set} />
    </SettingRow>
  );
}

/** Settings under a heading; gone with all of them. */
export function SettingGroup({ title, ids, children, action }: { title: string; ids: string[]; children: ReactNode; action?: ReactNode }) {
  if (!useAnyShown(ids)) return null;
  return (
    <section role="group" aria-label={title} className="flex min-w-0 flex-col gap-0.5">
      <div className="mb-1 flex items-center justify-between border-b border-border/60 pb-1">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}
