import { describe, expect, it } from "vitest";
import { EXAMPLES, emptyPlan } from "./examples";
import { parsePlanText, planToText } from "./plan-text";
import { PlanInputSchema, type PlanInput, type Work } from "./schema";

const START = "2026-12-07";
const PALETTE = ["#60a5fa", "#f472b6"];
let n = 0;
/** derived demand lines get ids by position in text; compare without them */
const norm = (p: PlanInput) => ({ ...p, work: p.work.map((w) => (w.demand.kind === "derived" ? { ...w, demand: { ...w.demand, items: w.demand.items.map((it) => ({ ...it, id: "" })) } } : w)) });
const newId = () => `n${++n}`;

describe("whole-plan text", () => {
  it("round-trips every example (printing the parsed plan gives the same text)", () => {
    for (const ex of EXAMPLES) {
      const p = ex.make(START);
      const text = planToText(p);
      const back = parsePlanText(text, { palette: PALETTE, newId });
      expect(back.ok, `${ex.id}: ${!back.ok && back.errors.join("; ")}`).toBe(true);
      if (!back.ok) continue;
      expect(planToText(back.value)).toBe(text);
      expect(PlanInputSchema.safeParse(back.value).success).toBe(true);
      // with the original as base, ids are kept too
      const same = parsePlanText(text, { base: p, palette: PALETTE, newId });
      expect(same.ok && same.value.work.map((w) => w.id)).toEqual(p.work.map((w) => w.id));
      // nothing is lost on the way: the parsed plan equals the original
      expect(same.ok && norm(PlanInputSchema.parse(same.value))).toEqual(norm(PlanInputSchema.parse(p)));
    }
  });

  it("pastes back a plan whose events come after its classes, with pins on generated tasks and a change its event no longer has", () => {
    const p = EXAMPLES.find((e) => e.id === "semester")!.make(START);
    // the user's plan: plain events after the class events, two Dinners (so changes name them "Dinner @20:00")
    p.events.push(
      { id: "dinner", title: "Dinner", category: "meal", start: "20:00", end: "20:45", weekdays: [0, 1, 3, 4, 5, 6] },
      { id: "dinner-wed", title: "Dinner", category: "meal", start: "21:30", end: "22:15", weekdays: [2] },
    );
    p.eventChanges.push(
      { id: "c-sd", eventId: "sd-wed", date: "2026-12-09", start: "17:00", end: "18:20" },
      { id: "c-din", eventId: "dinner", date: "2026-12-08", start: "20:45", end: "21:15" },
      // made before Dinner @20:00 stopped happening on Wednesdays
      { id: "c-old", eventId: "dinner", date: "2026-12-09", start: "20:45", end: "21:15" },
    );
    // pins on a class's generated task and on a repeat's occurrence print as their ids
    p.work.push({ id: "shave", name: "Shave", color: "#60a5fa", demand: { kind: "fixed", hours: 0.25 }, repeat: { every: 7 } });
    p.locks.push({ workId: "sd-tue@2026-12-08#s0:SD", date: "2026-12-09", hours: 0.25 }, { workId: "shave@2026-12-07", date: "2026-12-08", hours: 0.25 });
    const parsed = PlanInputSchema.parse(p);
    const back = parsePlanText(planToText(parsed), { base: parsed, palette: PALETTE, newId });
    expect(back.ok, !back.ok ? back.errors.join("; ") : "").toBe(true);
    if (!back.ok) return;
    expect(back.value.events.map((e) => e.id).sort()).toEqual(parsed.events.map((e) => e.id).sort());
    expect(back.value.events.find((e) => e.id === "dinner")?.start).toBe("20:00");
    expect(back.value.eventChanges.map((c) => `${c.id} ${c.eventId}`).sort()).toEqual(parsed.eventChanges.map((c) => `${c.id} ${c.eventId}`).sort());
    expect(back.value.locks.map((l) => l.workId)).toEqual(parsed.locks.map((l) => l.workId));
    // a change typed new on a day its event doesn't happen is still an error
    const typed = parsePlanText(planToText(parsed).replace("# event changes\n", "# event changes\n2026-12-16 Dinner @20:00: cancel\n"), { base: parsed, palette: PALETTE, newId });
    expect(!typed.ok && typed.errors.join(" ")).toMatch(/doesn't happen on 2026-12-16/);
  });

  it("names, notes and links come back as they were: commas, colons, #, numbers, line breaks", () => {
    const p = emptyPlan(START);
    const task = (id: string, name: string, more: Partial<PlanInput["work"][number]> = {}) => ({ id, name, color: "#60a5fa", demand: { kind: "fixed" as const, hours: 1 }, ...more });
    p.work = [task("so", "SO"), task("quiz", "Quiz #3", { notes: "see #2\nthen C#", link: "https://example.com/doc#part-2" }), task("cs", "C# book")];
    const once = { start: "10:00", end: "11:00", date: "2026-12-15" };
    p.events = [
      { id: "a", title: "Dinner, drinks", category: "", ...once },
      { id: "b", title: "Rome: day 1", category: "", ...once },
      { id: "c", title: "Quiz #3", category: "exam", ...once },
      { id: "d", title: "Orals", category: "exam", ...once, projectId: "so", generates: [{ id: "g", name: "Read ch 2, 3", hours: 1, from: -1, to: -1, edge: "start" }] },
      { id: "e", title: "Ride, long", category: "bike", start: "09:00", end: "10:00", everyDays: 4, anchor: "2026-12-07", cycle: { name: "Bike, run", day: 0 } },
      { id: "f", title: "Theory, part 1", category: "class", project: "SO", ...once },
    ];
    p.markers = [{ id: "m", title: "exam: maybe", date: "2026-12-20", kind: "other" }, { id: "n", title: "10:00 call", date: "2026-12-21", kind: "other" }];
    p.reminders = [{ id: "r1", on: "m", offsets: [1] }, { id: "r2", on: "m", offsets: [7] }];
    const plan = PlanInputSchema.parse(p);
    const back = parsePlanText(planToText(plan), { base: plan, palette: PALETTE, newId });
    expect(back.ok, back.ok ? "" : back.errors.join("; ")).toBe(true);
    if (!back.ok) return;
    const got = PlanInputSchema.parse(back.value);
    for (const e of plan.events) expect(got.events.find((x) => x.id === e.id), e.title).toEqual(e);
    expect(got.work).toEqual(plan.work);
    expect(got.markers).toEqual(plan.markers);
    expect(got.reminders).toEqual(plan.reminders);
  });

  it("a date that isn't on the calendar is an error on its line, in every section", () => {
    const bad = (section: string, line: string) => {
      const r = parsePlanText(`# plan\ndates: 2027-01-04 to 2027-04-30\n# ${section}\n${line}\n`, { palette: PALETTE, newId });
      return r.ok ? "no error" : r.errors.join(" ");
    };
    for (const [section, line] of [
      ["events", "2027-02-30 10:00-11:00 Dentist"],
      ["events", "Mon 10:00-11:00 Gym, 2027-02-01..2027-02-30"],
      ["recurring", 'SO\n  2027-02-30 10:00-11:00 "Exam"'],
      ["recurring", "SO\n  Mon 10:00-11:00, 2027-02-01..2027-02-30"],
      ["holidays", "2027-02-30 no class: Break"],
      ["changes", "2027-02-30 off Trip"],
      ["markers", "2027-02-30 exam: Physics"],
      ["work", "Essay\n  time: 2h\n  deadline: 2027-02-30"],
      ["work", "Essay\n  time: 2h\n  start: 2027-02-30"],
    ])
      expect(bad(section, line), line).toMatch(/Line \d+: /);
    expect(parsePlanText("# plan\ndates: 2027-01-04 to 2027-02-30\n", { palette: PALETTE, newId }).ok).toBe(false);
  });

  it("reads settings, pins and sections in any order", () => {
    const text = `# work
Essay
  time: 6h
  deadline: 2026-12-12
# plan
name: Test
dates: 2026-12-07 to 2026-12-13
buffer: 10%
min session: 30m
review: +20%, last 2 days
ramp-up: 1.5
re-plan from: 2026-12-09
# week
Mon 3h
Sat 5h
# pins
2026-12-08 1h30 Essay
`;
    const r = parsePlanText(text, { palette: PALETTE, newId });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.value;
    expect(p.name).toBe("Test");
    expect(p.horizon).toEqual({ start: "2026-12-07", end: "2026-12-13" });
    expect(p.modifiers).toMatchObject({ buffer: 0.1, minSession: 0.5, review: { enabled: true, extra: 0.2, days: 2 }, rampUp: { enabled: true, strength: 1.5 } });
    expect(p.replanFrom).toBe("2026-12-09");
    expect(p.capacity.weekday).toEqual([3, 0, 0, 0, 0, 5, 0]);
    expect(p.locks).toEqual([{ workId: p.work[0].id, date: "2026-12-08", hours: 1.5 }]);
  });

  it("reports errors with line numbers in the whole text", () => {
    const text = `# plan
dates: 2026-12-07 to 2026-12-13
colour: blue
# week
Mon lots
# pins
2026-12-08 1h Nothing
`;
    const r = parsePlanText(text, { palette: PALETTE, newId });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.find((e) => e.startsWith("Line 3:"))).toMatch(/unknown setting/);
    expect(r.errors.find((e) => e.startsWith("Line 5:"))).toBeTruthy();
    expect(r.errors.find((e) => e.startsWith("Line 7:"))).toMatch(/no work called/);
  });

  it("needs a plan section with dates", () => {
    const r = parsePlanText("# week\nMon 3h\n", { palette: PALETTE, newId });
    expect(r.ok).toBe(false);
  });
});

describe("stable task ids (TODO 29)", () => {
  const text = (extra = "") => `# plan
dates: 2026-12-07 to 2026-12-13
# work
SO
  Prep Thu 3 Dec
    time: 15m
${extra}  Flashcards
    time: 45m
IRM
  Prep Thu 3 Dec
    time: 15m
`;
  it("gives new tasks ids from their path, so removing one doesn't shift the others", () => {
    const a = parsePlanText(text("  Lab report\n    time: 1h\n"), { palette: PALETTE, newId });
    const b = parsePlanText(text(), { palette: PALETTE, newId });
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    const ids = (p: PlanInput) => Object.fromEntries(p.work.map((w) => [`${p.work.find((x) => x.id === w.parent)?.name ?? ""}/${w.name}`, w.id]));
    expect(ids(a.value)["SO/Flashcards"]).toBe("so/flashcards");
    expect(ids(b.value)["SO/Flashcards"]).toBe("so/flashcards");
    expect(ids(a.value)["IRM/Prep Thu 3 Dec"]).toBe("irm/prep-thu-3-dec");
  });

  it("keeps an explicit id through text, and prints it only when it isn't the derived one", () => {
    const r = parsePlanText(text().replace("    time: 45m\n", "    time: 45m\n    id: fc-so-1\n"), { palette: PALETTE, newId });
    expect(r.ok && r.value.work.find((w) => w.name === "Flashcards")?.id).toBe("fc-so-1");
    if (!r.ok) return;
    const out = planToText(r.value);
    expect(out).toContain("id: fc-so-1");
    expect(out).not.toContain("id: so/");
  });

  it("warns about logged time on tasks that no longer exist", async () => {
    const { schedule } = await import("./schedule");
    const { createNodeSolver } = await import("./solver-node");
    const r = parsePlanText(text(), { palette: PALETTE, newId });
    if (!r.ok) return;
    const s = await schedule(r.value, createNodeSolver(), [{ id: "x", at: 1, kind: "checkin", workId: "w7", date: "2026-12-07", hours: 1, block: "day" }]);
    expect(s.issues.some((i) => i.message.startsWith("1 log entries point at tasks that aren't in the plan any more (w7)"))).toBe(true);
  });
});

describe("pasted lines keep their items' ids by content (TODO 'Before more days' A3)", () => {
  const plan = () => {
    const p = EXAMPLES.find((e) => e.id === "semester")!.make(START);
    p.events.push(
      { id: "lunch", title: "Lunch", category: "meal", start: "14:00", end: "14:45", weekdays: [0, 1, 2, 3, 4, 5, 6] },
      { id: "gym", title: "Gym", category: "gym", start: "18:00", end: "19:00", weekdays: [0, 2, 4] },
    );
    p.holidays.push({ id: "hol-a", from: "2026-12-08", to: "2026-12-08", categories: ["class"], label: "Imaculada" }, { id: "hol-b", from: "2026-12-24", to: "2026-12-26", categories: ["class"], label: "Christmas" });
    p.capacity.exceptions.push(
      { id: "x1", from: "2026-12-10", to: "2026-12-10", op: "set", value: 2, label: "Short" },
      { id: "paint-1", from: "2026-12-11", to: "2026-12-11", op: "set", value: 0, label: "" },
    );
    return PlanInputSchema.parse(p);
  };
  const ids = <T extends { id: string }>(xs: T[], label: (x: T) => string) => Object.fromEntries(xs.map((x) => [label(x), x.id]));

  it("inserting a line at the top, deleting one and swapping two keep every other id", () => {
    const p = plan();
    let text = planToText(p);
    text = text.replace("# events\n", "# events\ndaily 07:00-07:30 Breakfast\n");
    text = text.replace(/^.*Lunch.*\n/m, "");
    text = text.replace("# holidays\n", "# holidays\n2026-12-31 no class: New Year\n");
    text = text.replace("# changes\n", "# changes\n2026-12-09 = 1h Busy\n");
    const back = parsePlanText(text, { base: p, palette: PALETTE, newId });
    expect(back.ok, !back.ok ? back.errors.join("; ") : "").toBe(true);
    if (!back.ok) return;
    const v = back.value;
    expect(v.events.find((e) => e.title === "Gym")?.id).toBe("gym");
    expect(v.events.some((e) => e.id === "lunch")).toBe(false);
    expect(v.events.find((e) => e.title === "Breakfast")?.id).not.toBe("gym");
    expect(ids(v.holidays, (h) => h.label)).toMatchObject({ Imaculada: "hol-a", Christmas: "hol-b" });
    expect(ids(v.capacity.exceptions, (c) => c.from)).toMatchObject({ "2026-12-10": "x1", "2026-12-11": "paint-1" });
    expect(v.capacity.exceptions.find((c) => c.from === "2026-12-09")!.id).not.toMatch(/^(x1|paint-1)$/);
  });

  it("a line edited in place (a new time) keeps its id", () => {
    const p = plan();
    const back = parsePlanText(planToText(p).replace("18:00-19:00", "18:30-19:30"), { base: p, palette: PALETTE, newId });
    expect(back.ok && back.value.events.find((e) => e.title === "Gym")?.id).toBe("gym");
    // a new name at the same time and days, too
    const renamed = parsePlanText(planToText(p).replace("gym: Gym", "gym: Weights"), { base: p, palette: PALETTE, newId });
    expect(renamed.ok && renamed.value.events.find((e) => e.title === "Weights")?.id).toBe("gym");
  });
});

describe("legacy study: line (the study-plan UI is gone; old text must still load)", () => {
  const withStudy = () => {
    const p = emptyPlan("2026-12-07");
    p.horizon.end = "2026-12-20";
    return planToText(p).replace(/# work\n/, "# work\nALP\n  study: 2 sections, write 2h, review 1h, 1 past exam 1h30, exam 2026-12-20\n");
  };
  const ids = () => { let k = 0; return () => `n${k++}`; };

  it("makes the parts once, and they are written as ordinary parts after", () => {
    const back = parsePlanText(withStudy(), { palette: ["#60a5fa"], newId: ids() });
    if (!back.ok) throw new Error(back.errors.join("; "));
    const alp = back.value.work.find((w) => w.name === "ALP")!;
    expect(alp.deadline).toBe("2026-12-19");
    expect(back.value.work.filter((w) => w.parent === alp.id).map((w) => w.name)).toEqual(["Flashcards writing: section 1", "Flashcards writing: section 2", "Flashcards review: section 1", "Flashcards review: section 2", "Past exam 1"]);
    const review = back.value.work.find((w) => w.name === "Flashcards review: section 1")!;
    expect(review).toMatchObject({ deadline: "2026-12-19", spread: 2, minSession: 0.25 });
    const again = planToText(back.value);
    expect(again).not.toContain("study:");
    expect(again).toContain("spread: every 2 days");
  });

  it("still reports a line it can't read", () => {
    const bad = parsePlanText(withStudy().replace("exam 2026-12-20", "soon"), { palette: ["#60a5fa"], newId: () => "x" });
    expect(!bad.ok && bad.errors.join(" ")).toMatch(/can't read "soon"/);
  });
});

describe("every name comes back (TODO 'plan text that can't be loaded back')", () => {
  const fixed = (hours: number) => ({ kind: "fixed" as const, hours });
  const w = (id: string, name: string, more: Partial<Work> = {}): Work => ({ id, name, color: "#60a5fa", priority: 3, demand: fixed(1), ...more });
  const plan = (over: Partial<PlanInput>): PlanInput => PlanInputSchema.parse({ ...emptyPlan(START), ...over });
  /** pasted into an empty plan and over itself: the same plan both times, ids and all */
  const same = (p: PlanInput) => {
    const text = planToText(p);
    for (const base of [undefined, p]) {
      const back = parsePlanText(text, { palette: PALETTE, newId, base });
      expect(back.ok, `${!back.ok && back.errors.join("; ")}\n${text}`).toBe(true);
      // a marker with a name of its own gets a new id in an empty plan
      const ids = (x: PlanInput) => ({ work: base ? x.work : x.work.map((k) => (k.deadlineMarker ? { ...k, deadlineMarker: x.markers.find((m) => m.id === k.deadlineMarker)?.title } : k)), markers: x.markers.map((m) => (base ? m : { ...m, id: "", projectId: x.work.find((k) => k.id === m.projectId)?.color })), locks: x.locks });
      if (back.ok) expect(ids(back.value)).toEqual(ids(p));
      if (back.ok) expect(planToText(back.value)).toBe(text);
    }
    return text;
  };

  it("two markers with one name, one with none, and ones with a # in them", () => {
    const text = same(
      plan({
        markers: [
          { id: "m1", date: "2026-12-10", title: "Exam", kind: "exam" },
          { id: "m2", date: "2026-12-12", title: "Exam", kind: "exam", projectId: "p" },
          { id: "m3", date: "2026-12-13", title: "", kind: "other" },
          { id: "m4", date: "2026-12-14", title: "Quiz #P", kind: "other", projectId: "p" },
          { id: "m5", date: "2026-12-15", title: "Trip (id: 4)", kind: "other" },
          { id: "m6", date: "2026-12-16", title: "exam: oral", kind: "other" },
        ],
        work: [
          w("p", "P"),
          w("a", "Study", { deadline: "2026-12-12", deadlineMarker: "m2" }),
          w("b", "Rest", { deadline: "2026-12-13", deadlineMarker: "m3" }),
          w("c", "Revise", { deadline: "2026-12-14", deadlineMarker: "m4" }),
        ],
      }),
    );
    expect(text).toContain("2026-12-12 exam: Exam #P (id: m2)");
  });

  it("two tasks with one name in one group, waited on, pinned and due by", () => {
    same(
      plan({
        work: [
          w("g", "Course", { demand: fixed(0) }),
          w("r1", "Read", { parent: "g" }),
          w("r2", "read", { parent: "g", after: ["r1"] }),
          w("x", "Read", { after: ["r2"] }),
          w("y", "Buy milk, eggs", { deadline: "2026-12-11" }),
          w("z", "Cook", { after: ["y", "x"] }),
          w("s", "A/B test"),
          w("t", "Write up", { after: ["s"] }),
        ],
        locks: [
          { workId: "r2", date: "2026-12-08", hours: 1 },
          { workId: "x", date: "2026-12-09", hours: 1 },
          { workId: "s", date: "2026-12-09", hours: 0.5 },
        ],
      }),
    );
  });

  it("a task without a name, and names that look like something else", () => {
    const names = ["", "# Buy", "time: x", "Call mum # later", '"quoted"', '"half', "big 3: plan", "#3", "say \\ this", "C# notes", "10: what", "task@a"];
    same(plan({ work: names.map((name, i) => w(`w${i}`, name, i ? { after: [`w${i - 1}`] } : {})), locks: names.map((_, i) => ({ workId: `w${i}`, date: "2026-12-08", hours: 0.25 })) }));
  });

  it("a project's tag when two projects have its name, or its name is odd", () => {
    same(
      plan({
        markers: [
          { id: "m1", date: "2026-12-10", title: "One", kind: "other", projectId: "p2" },
          { id: "m2", date: "2026-12-11", title: "Two", kind: "other", projectId: "q" },
        ],
        work: [w("p1", "Home"), w("p2", "Home"), w("q", "# odd")],
      }),
    );
  });

  it("reminders on a twin or an unnamed task", () => {
    const p = plan({
      markers: [
        { id: "m1", date: "2026-12-10", title: "Exam", kind: "exam" },
        { id: "m2", date: "2026-12-12", title: "Exam", kind: "exam" },
      ],
      work: [w("a", "", { deadline: "2026-12-12" }), w("b", "Exam", { deadline: "2026-12-12" }), w("c", "Pay: rent", { deadline: "2026-12-12" })],
      reminders: ["m1", "m2", "a", "b", "c"].map((on) => ({ id: `r-${on}`, on, offsets: [7, 1] })),
    });
    const back = parsePlanText(planToText(p), { palette: PALETTE, newId });
    expect(back.ok && back.value.reminders.map((r) => r.on)).toEqual(["m1", "m2", "a", "b", "c"]);
  });

  it("a holiday that cancels no kind of event", () => {
    const p = plan({ holidays: [{ id: "h", from: "2026-12-24", to: "2026-12-26", categories: [], label: "Christmas" }, { id: "i", from: "2026-12-30", to: "2026-12-30", categories: [], label: "" }] });
    const back = parsePlanText(planToText(p), { palette: PALETTE, newId, base: p });
    expect(!back.ok && back.errors).toBe(false);
    expect(back.ok && back.value.holidays).toEqual(p.holidays);
  });

  it("another plan's text goes by names: it never takes this plan's tasks by their place", () => {
    const mine = plan({ work: [w("a", "Calculus"), w("b", "Physics"), w("c", "Read"), w("d", "Gym")] });
    const text = planToText(plan({ work: [w("e", "History"), w("f", "Read"), w("h", "Swim"), w("i", "Piano")] }));
    const back = parsePlanText(text, { palette: PALETTE, newId, base: mine });
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    const ids = back.value.work.map((x) => x.id);
    expect(ids).not.toContain("a");
    expect(ids).not.toContain("b");
    expect(ids).not.toContain("d");
  });
});
