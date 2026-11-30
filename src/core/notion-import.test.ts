import { describe, expect, it } from "vitest";
import { emptyPlan } from "./examples";
import { applyImport, classify, guessMapping, parseCsv, parseDate, parseDateCell, parseEstimate } from "./notion-import";
import { PlanInputSchema } from "./schema";

const CSV = `﻿Name,Status,Proyecto,Fecha,Estimate
"Prac Ágiles, parte 2",In progress,RC,"December 12, 2026",3h
Pregame Sprint 2,Not started,Marengos,"December 9, 2026",
2w EP2,Not started,SO,December 3 2026,
Leer capítulo 4,Not started,SO,,1h30
Llamar al banco,Not started,,,
Escribir blog,Backlog,Career,,4h
Entregar práctica 1,Done,RC,"November 20, 2026",2h
"Notas con ""comillas""",Not started,RC,"December 1, 2026 → December 5, 2026",90 min
`;

describe("Notion CSV import", () => {
  it("parses CSV with quotes, commas and a BOM, and guesses the columns", () => {
    const rows = parseCsv(CSV);
    expect(rows[0]).toEqual(["Name", "Status", "Proyecto", "Fecha", "Estimate"]);
    expect(rows[1][0]).toBe("Prac Ágiles, parte 2");
    expect(rows[8][0]).toBe('Notas con "comillas"');
    expect(guessMapping(rows[0])).toEqual({ title: 0, status: 1, area: 2, date: 3, estimate: 4 });
  });

  it("reads Notion dates, ranges and estimates", () => {
    expect(parseDate("December 12, 2026")).toBe("2026-12-12");
    expect(parseDate("Dec 3, 2026 9:00 AM")).toBe("2026-12-03");
    expect(parseDate("12 de diciembre de 2026")).toBe("2026-12-12");
    expect(parseDate("2026-12-12T10:00")).toBe("2026-12-12");
    expect(parseDateCell("December 1, 2026 → December 5, 2026")).toEqual({ start: "2026-12-01", end: "2026-12-05" });
    expect(parseEstimate("90 min")).toBe(1.5);
    expect(parseEstimate("1,5")).toBe(1.5);
    expect(parseEstimate("2 hours")).toBe(2);
    expect(parseEstimate("")).toBeNull();
  });

  it("classifies rows: tasks, markers for dates to remember, inbox without an estimate, done skipped", () => {
    const rows = parseCsv(CSV);
    const r = classify(rows.slice(1), guessMapping(rows[0]));
    const by = (n: string) => r.find((x) => x.name.startsWith(n))!;
    expect(by("Prac Ágiles")).toMatchObject({ kind: "task", status: "next", hours: 3, date: "2026-12-12", area: "RC" });
    expect(by("Pregame")).toMatchObject({ kind: "marker", why: "sounds like a date to remember" });
    expect(by("2w EP2")).toMatchObject({ kind: "marker" });
    expect(by("Leer")).toMatchObject({ kind: "task", status: "next", hours: 1.5 });
    expect(by("Llamar")).toMatchObject({ kind: "task", status: "inbox", why: "needs an estimate" });
    expect(by("Escribir")).toMatchObject({ status: "backlog" });
    expect(by("Entregar")).toMatchObject({ include: false, status: "done" });
    expect(by("Notas")).toMatchObject({ start: "2026-12-01", date: "2026-12-05", hours: 1.5 });
  });

  it("adds tasks under area groups and markers, as a valid plan", () => {
    const rows = parseCsv(CSV);
    const p = emptyPlan("2026-11-30");
    let n = 0;
    const res = applyImport(p, classify(rows.slice(1), guessMapping(rows[0])), () => `i${++n}`, ["#60a5fa", "#f472b6"]);
    expect(res).toEqual({ tasks: 5, markers: 2 });
    expect(p.work.filter((w) => !w.parent && w.demand.kind === "fixed" && w.demand.hours === 0).map((w) => w.name)).toEqual(["RC", "SO", "Career"]);
    expect(p.work.find((w) => w.name === "Llamar al banco")).toMatchObject({ status: "inbox", notes: expect.stringMatching(/estimate/) });
    expect(p.markers.map((m) => m.title)).toEqual(["Pregame Sprint 2", "2w EP2"]);
    expect(PlanInputSchema.safeParse(p).success).toBe(true);
  });
});
