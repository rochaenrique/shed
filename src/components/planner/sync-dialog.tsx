"use client";

import { confirmIt, tellIt } from "@/logic/questions";
import { Cloud, CloudOff, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { HOSTED, serverBase, setServerBase } from "@/lib/sync-api";
import { inDesktopApp } from "@/lib/plan-store";
import { cn } from "@/lib/utils";
import type { AccountPlan, SyncControl, SyncStatus } from "./use-sync";

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** The header's sync status; a click opens the Sync dialog. */
export function SyncButton({ status, onClick }: { status: SyncStatus; onClick: () => void }) {
  const p = status.phase;
  const label =
    p === "loading"
      ? ""
      : p === "signed-out"
        ? "Sync"
        : p === "locked"
          ? "Sync: unlock"
          : p === "off"
            ? "Sync off"
            : p === "syncing"
              ? status.progress
                ? `${status.progress.sent}/${status.progress.total}`
                : "syncing"
              : p === "synced"
                ? status.at
                  ? `synced ${clock(status.at)}`
                  : "synced"
                : p === "offline"
                  ? "offline"
                  : "sync error";
  const Icon = p === "syncing" ? Loader2 : p === "error" ? TriangleAlert : p === "offline" || p === "off" || p === "signed-out" ? CloudOff : Cloud;
  return (
    <button
      type="button"
      onClick={onClick}
      title={status.error ?? "Sync between your devices"}
      className={cn("flex h-6 items-center gap-1.5 rounded-sm px-2 text-xs tabular-nums hover:bg-muted", p === "error" || p === "locked" ? "text-amber-200" : "text-muted-foreground hover:text-foreground")}
    >
      <Icon className={cn("size-3.5", p === "syncing" && "animate-spin")} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

/**
 * Clean sync and override from this device (Sync → Account, and the palette): asks first, then
 * the server drops what it keeps of this plan and this device uploads it again. Resolves true when done.
 */
export async function cleanSyncFromHere(sync: SyncControl, planName: string): Promise<boolean> {
  const ok = await confirmIt({
    title: "Clean sync and override from this device?",
    message: `For a sync that fails or is stuck. The server forgets what it keeps of “${planName || "this plan"}”, and this device uploads its copy again: every version, check-in and branch it has. Your other devices then get this copy; what only they have stays on them, but no longer on the server. The passphrase, the account and its other plans don't change.`,
    ok: "Clean and override",
    danger: true,
  });
  if (!ok) return false;
  try {
    await sync.overrideFromHere();
    return true;
  } catch (e) {
    await tellIt("Couldn't clean sync", (e as Error).message);
    return false;
  }
}

/** Signing in, the passphrase, this plan, the account's plans, and the settings. */
export function SyncDialog({ open, onOpenChange, sync, planName }: { open: boolean; onOpenChange: (o: boolean) => void; sync: SyncControl; planName: string }) {
  const { status } = sync;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sync</DialogTitle>
          <DialogDescription>Your plans on all your devices, end-to-end encrypted: the server keeps them, but can&apos;t read them.</DialogDescription>
        </DialogHeader>
        {status.error && <p className="rounded-md border border-amber-400/40 bg-amber-400/10 px-2.5 py-1.5 text-xs text-amber-100">{status.error}</p>}
        {status.phase === "loading" ? null : status.phase === "signed-out" ? (
          <SignIn sync={sync} />
        ) : status.phase === "locked" ? (
          <Unlock sync={sync} />
        ) : (
          <Ready sync={sync} planName={planName} onClose={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Runs an action, showing it's busy and what went wrong. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, go, setError };
}

const Err = ({ e }: { e: string | null }) => (e ? <p className="text-xs text-red-300">{e}</p> : null);
const section = "flex flex-col gap-2 border-t border-border/60 pt-3";

function SignIn({ sync }: { sync: SyncControl }) {
  const [create, setCreate] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const a = useAction();
  return (
    <form
      className="flex flex-col gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        void a.go(() => sync.signIn(email.trim(), password, create));
      }}
    >
      <div className="flex gap-1 text-xs">
        {(["Sign in", "Create account"] as const).map((t, i) => (
          <button key={t} type="button" onClick={() => setCreate(i === 1)} className={cn("rounded px-2 py-1", create === (i === 1) ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}>
            {t}
          </button>
        ))}
      </div>
      <Input type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <Input type="password" autoComplete={create ? "new-password" : "current-password"} placeholder={create ? "Password (10 characters or more)" : "Password"} value={password} onChange={(e) => setPassword(e.target.value)} minLength={create ? 10 : undefined} required />
      {create && <p className="text-xs text-muted-foreground">There&apos;s no password reset yet: if you forget it, make a new account. Your plans stay on your devices either way.</p>}
      <Err e={a.error} />
      <Button type="submit" disabled={a.busy}>
        {a.busy && <Loader2 className="animate-spin" />}
        {create ? "Create account" : "Sign in"}
      </Button>
      <ServerField />
    </form>
  );
}

function Unlock({ sync }: { sync: SyncControl }) {
  const first = !sync.status.hasKey;
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [resetting, setResetting] = useState(false);
  const a = useAction();
  const choose = first || resetting;
  return (
    <form
      className="flex flex-col gap-2 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (choose && p1 !== p2) return a.setError("The two passphrases differ.");
        if (choose && p1.length < 8) return a.setError("Use 8 characters or more (a few words is good).");
        void a.go(() => (resetting ? sync.resetSync(p1) : first ? sync.choosePassphrase(p1) : sync.enterPassphrase(p1)));
      }}
    >
      <p className="text-xs text-muted-foreground">Signed in as {sync.status.account?.email}.</p>
      <p className="font-medium">{resetting ? "Reset sync with a new passphrase" : first ? "Choose a sync passphrase" : "Enter your sync passphrase"}</p>
      <p className="text-xs text-muted-foreground">
        {resetting
          ? "The server forgets this account's plans and key; this device uploads its plan again under the new passphrase. Your other devices keep their plans, and ask for the new passphrase."
          : first
            ? "It encrypts your plans before they leave this device. It's not your password: the server never sees it, so nobody can reset it. Forget it and the server copy is lost (your devices keep theirs)."
            : "The one you chose on your first device. Each device asks once."}
      </p>
      <Input type="password" autoComplete="off" placeholder="Sync passphrase" value={p1} onChange={(e) => setP1(e.target.value)} required autoFocus />
      {choose && <Input type="password" autoComplete="off" placeholder="Again" value={p2} onChange={(e) => setP2(e.target.value)} required />}
      <Err e={a.error} />
      <Button type="submit" disabled={a.busy}>
        {a.busy && <Loader2 className="animate-spin" />}
        {resetting ? "Reset sync" : first ? "Set passphrase and sync" : "Unlock"}
      </Button>
      <div className="flex justify-between text-xs">
        {!first ? (
          <button type="button" className="text-muted-foreground underline hover:text-foreground" onClick={() => setResetting((r) => !r)}>
            {resetting ? "Back" : "Forgot it?"}
          </button>
        ) : (
          <span />
        )}
        <button type="button" className="text-muted-foreground underline hover:text-foreground" onClick={() => void sync.signOut()}>
          Sign out
        </button>
      </div>
    </form>
  );
}

function Ready({ sync, planName, onClose }: { sync: SyncControl; planName: string; onClose: () => void }) {
  const { status, device, settings } = sync;
  const on = status.phase !== "off";
  const [plans, setPlans] = useState<AccountPlan[] | null>(null);
  const list = useAction();
  const opening = useAction();
  useEffect(() => {
    void list.go(async () => setPlans(await sync.accountPlans()));
    // once, when opened; and after the first sync of this plan
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.at === undefined]);

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex flex-col gap-1">
        <label className="flex items-center justify-between gap-3">
          <span>
            Sync <b className="font-medium">{planName || "this plan"}</b>
          </span>
          <Switch checked={on} onCheckedChange={(v) => void (v ? sync.turnOn() : sync.turnOff())} />
        </label>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          {status.phase === "syncing" ? (status.progress ? `Uploading ${status.progress.sent} of ${status.progress.total}…` : "Syncing…") : status.phase === "synced" ? `Synced${status.at ? ` at ${clock(status.at)}` : ""}.` : status.phase === "offline" ? "Offline: changes go up when you're back." : status.phase === "off" ? "This plan stays on this device." : null}
          {on && (
            <button type="button" className="inline-flex items-center gap-1 underline hover:text-foreground" onClick={() => void sync.run()}>
              <RefreshCw className="size-3" /> now
            </button>
          )}
        </p>
        {status.changes?.length ? <p className="text-xs text-muted-foreground">Last: {status.changes.join("; ")}</p> : null}
        {status.skipped?.length ? (
          <p className="rounded-md border border-amber-400/40 bg-amber-400/10 px-2.5 py-1.5 text-xs text-amber-100">
            The last sync left out {status.skipped.length === 1 ? "one piece" : `${status.skipped.length} pieces`} (the rest went through):{" "}
            {status.skipped
              .slice(0, 3)
              .map((x) => `${x.what}: ${x.why}`)
              .join("; ")}
            {status.skipped.length > 3 ? "; …" : ""}. Each sync tries again; if it keeps happening, Clean sync and override from this device (Account, below).
          </p>
        ) : null}
      </div>

      <div className={section}>
        <p className="font-medium">Plans in your account</p>
        {plans === null ? (
          <p className="text-xs text-muted-foreground">{list.busy ? "Loading…" : null}</p>
        ) : plans.length === 0 ? (
          <p className="text-xs text-muted-foreground">None yet: turn on sync for this plan to upload it.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {plans.map((p) => (
              <li key={p.planId} className="flex items-center gap-2 text-xs">
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="text-muted-foreground tabular-nums">
                  {new Date(p.updatedAt).toLocaleDateString()} · {(p.bytes / 1e6).toFixed(1)} MB
                </span>
                {p.planId === sync.wirePlanId ? (
                  <span className="w-12 text-right text-muted-foreground">open</span>
                ) : (
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={opening.busy}
                    onClick={async () => {
                      if (!(await confirmIt({ title: `Open “${p.name}” here?`, message: `It replaces the plan open now${on ? " (that one stays in your account)" : " (export it first to keep a copy)"}. Undo brings this one back.`, ok: "Open" }))) return;
                      void opening.go(() => sync.openPlan(p.planId)).then((ok) => ok && onClose());
                    }}
                  >
                    Open
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <Err e={list.error ?? opening.error} />
      </div>

      <div className={section}>
        <p className="font-medium">This device</p>
        <label className="flex items-center justify-between gap-3 text-xs">
          <span className="text-muted-foreground">Name (shown on branches: &quot;main · {device?.name}&quot;)</span>
          <Input key={device?.name} className="h-7 w-32 text-xs" defaultValue={device?.name} onBlur={(e) => void sync.renameDevice(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} aria-label="Device name" />
        </label>
        <label className="flex items-center justify-between gap-3 text-xs">
          <span className="text-muted-foreground">Changes from other devices</span>
          <select value={settings.mode} onChange={(e) => void sync.setMode(e.target.value === "review" ? "review" : "apply")} className="rounded-md border border-border bg-transparent px-2 py-1 text-xs" aria-label="Changes from other devices">
            <option value="apply">apply to my plan</option>
            <option value="review">keep them in a branch</option>
          </select>
        </label>
        <p className="text-xs text-muted-foreground">
          {settings.mode === "review" ? "The branch you're on never moves by itself: what comes in waits on \"<branch> · <device>\" until you use it." : "When both devices changed the same branch, yours stays and theirs waits on a branch to compare."}
        </p>
      </div>

      <Account sync={sync} planName={planName} />
    </div>
  );
}

function Account({ sync, planName }: { sync: SyncControl; planName: string }) {
  const [form, setForm] = useState<null | "passphrase" | "reset" | "delete">(null);
  const [a1, setA1] = useState("");
  const [a2, setA2] = useState("");
  const [a3, setA3] = useState("");
  const act = useAction();
  const [done, setDone] = useState<string | null>(null);
  const show = (f: typeof form) => {
    setForm(form === f ? null : f);
    setA1("");
    setA2("");
    setA3("");
    act.setError(null);
    setDone(null);
  };
  const link = "text-muted-foreground underline hover:text-foreground";
  return (
    <div className={section}>
      <p className="font-medium">Account</p>
      <p className="text-xs text-muted-foreground">{sync.status.account?.email}</p>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <button type="button" className={link} onClick={() => show("passphrase")}>
          Change passphrase
        </button>
        <button type="button" className={link} onClick={() => show("reset")}>
          Reset sync
        </button>
        <button
          type="button"
          className={link}
          title="When sync fails or is stuck: the server forgets this plan, and this device uploads its copy again"
          onClick={() => {
            show(null);
            void cleanSyncFromHere(sync, planName).then((ok) => ok && setDone("Sync cleaned: this device uploaded its copy of the plan again."));
          }}
        >
          Clean sync and override from this device
        </button>
        <button type="button" className={link} onClick={() => void sync.signOut()}>
          Sign out
        </button>
        <button type="button" className="text-red-300/80 underline hover:text-red-200" onClick={() => show("delete")}>
          Delete account
        </button>
      </div>
      {form && (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (form !== "delete" && (form === "passphrase" ? a2 !== a3 : a1 !== a2)) return act.setError("The two new passphrases differ.");
            void act
              .go(() => (form === "passphrase" ? sync.changePassphrase(a1, a2) : form === "reset" ? sync.resetSync(a1) : sync.deleteAccount(a1)))
              .then((ok) => ok && (setDone(form === "passphrase" ? "Passphrase changed. Your other devices keep working." : form === "reset" ? "Sync reset: this device uploaded its plan again." : null), setForm(null)));
          }}
        >
          {form === "passphrase" && (
            <>
              <Input type="password" autoComplete="off" placeholder="Current passphrase" value={a1} onChange={(e) => setA1(e.target.value)} required />
              <Input type="password" autoComplete="off" placeholder="New passphrase" value={a2} onChange={(e) => setA2(e.target.value)} minLength={8} required />
              <Input type="password" autoComplete="off" placeholder="New passphrase again" value={a3} onChange={(e) => setA3(e.target.value)} required />
            </>
          )}
          {form === "reset" && (
            <>
              <p className="text-xs text-muted-foreground">For a forgotten passphrase. The server forgets all plans in this account and the key; this device uploads its open plan again under a new passphrase. Other devices keep their plans and ask for the new passphrase (their plans that aren&apos;t open here need sync turned on again there).</p>
              <Input type="password" autoComplete="off" placeholder="New passphrase" value={a1} onChange={(e) => setA1(e.target.value)} minLength={8} required />
              <Input type="password" autoComplete="off" placeholder="Again" value={a2} onChange={(e) => setA2(e.target.value)} required />
            </>
          )}
          {form === "delete" && (
            <>
              <p className="text-xs text-muted-foreground">Deletes the account and everything the server keeps for it. Plans stay on your devices.</p>
              <Input type="password" autoComplete="current-password" placeholder="Your password" value={a1} onChange={(e) => setA1(e.target.value)} required />
            </>
          )}
          <Err e={act.error} />
          <Button type="submit" size="sm" variant={form === "passphrase" ? "default" : "destructive"} disabled={act.busy}>
            {act.busy && <Loader2 className="animate-spin" />}
            {form === "passphrase" ? "Change passphrase" : form === "reset" ? "Reset sync" : "Delete account"}
          </Button>
        </form>
      )}
      {done && <p className="text-xs text-emerald-300">{done}</p>}
      <ServerField />
    </div>
  );
}

/** Which server to sync with (development; the desktop app uses the hosted site). */
function ServerField() {
  const [v, setV] = useState(() => (typeof localStorage === "undefined" ? "" : (localStorage.getItem("shed-sync-server") ?? "")));
  const shown = serverBase() || (typeof location === "undefined" ? "" : location.origin);
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">Server: {shown}</summary>
      <div className="mt-1.5 flex gap-1.5">
        <Input className="h-7 text-xs" placeholder={inDesktopApp() ? HOSTED : "this site"} value={v} onChange={(e) => setV(e.target.value)} aria-label="Sync server" />
        <Button
          size="sm"
          variant="outline"
          type="button"
          onClick={() => {
            setServerBase(v.trim() || null);
            location.reload();
          }}
        >
          Use
        </Button>
      </div>
    </details>
  );
}
