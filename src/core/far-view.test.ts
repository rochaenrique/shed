import { describe, expect, it } from "vitest";
import { dateRange } from "./dates";
import { cellItems, cellLabel, cellShare, farCells, farMonthHours, monthLabel, placeItems } from "./far-view";
import type { Schedule } from "./schedule";
import { plannedBlocks } from "./task-rows";

// near by day to Jan 31, then February in weeks and March in one four-week cell; an hour of the essay a day,
// and the gym only on Saturdays
const days = dateRange("2027-01-25", "2027-03-28");
const sat = (d: string) => new Date(`${d}T00:00Z`).getUTCDay() === 6;
const sched = {
  days: days.map((date) => ({
    date,
    capacity: sat(date) ? 0 : 4,
    allocated: sat(date) ? 3 : 1,
    sessions: [{ bucketIndex: 0, start: 10, duration: 1, pinned: date === "2027-02-10" }, ...(sat(date) ? [{ bucketIndex: 1, start: 12, duration: 2 }] : [])],
  })),
  buckets: [{ id: "essay" }, { id: "gym" }],
  alloc: [days.map(() => 1), days.map((d) => (sat(d) ? 2 : 0))],
  stats: {
    coarse: {
      nearEnd: "2027-01-31",
      farCells: [
        { from: "2027-02-01", to: "2027-02-07" },
        { from: "2027-02-08", to: "2027-02-14" },
        { from: "2027-02-15", to: "2027-02-21" },
        { from: "2027-02-22", to: "2027-02-28" },
        { from: "2027-03-01", to: "2027-03-28" },
      ],
    },
  },
} as unknown as Schedule;

describe("days planned by week, as amounts", () => {
  it("each far cell with its hours, in all and per item", () => {
    const cells = farCells(sched);
    expect(cells.map((c) => c.hours)).toEqual([9, 9, 9, 9, 36]);
    expect(cellItems(sched, cells[4])).toEqual([28, 8]);
    expect(cellLabel(cells[4])).toBe("~36h in Mar 1 – Mar 28");
  });

  it("a day is drawn with its share by capacity; the shares add up to the cell", () => {
    const c = farCells(sched)[0];
    const share = dateRange(c.from, c.to).map((_, i) => cellShare(sched, c, c.first + i));
    expect(share.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(share[5]).toBe(0);
    expect(share[0]).toBeCloseTo(1 / 6);
    // no capacity anywhere: evenly
    const none = { ...sched, days: sched.days.map((d) => ({ ...d, capacity: 0 })) };
    expect(cellShare(none, c, c.first)).toBeCloseTo(1 / 7);
  });

  it("a month's hours, only when all of it is planned by week", () => {
    expect(farMonthHours(sched, "2027-01-28")).toBeNull();
    expect(farMonthHours(sched, "2027-02-14")).toBe(36);
    expect(farMonthHours(sched, "2027-03-01")).toBe(36);
    expect(farMonthHours(sched, "2027-06-01")).toBeNull();
  });

  it("a plan without far cells has none of it", () => {
    const plain = { ...sched, stats: {} } as unknown as Schedule;
    expect(farCells(plain)).toEqual([]);
    expect(farCells(null)).toEqual([]);
    expect(farMonthHours(plain, "2027-02-01")).toBeNull();
    expect(plannedBlocks(plain, [], "essay", "2027-02-01").some((b) => b.rough)).toBe(false);
  });

  it("a task's blocks: near ones one by one, far ones by month, a fixed far block with its day", () => {
    const items = placeItems(plannedBlocks(sched, [], "essay", "2027-01-30"));
    expect(items.map((i) => ("block" in i ? i.block.date : monthLabel(i)))).toEqual(["2027-01-30", "2027-01-31", "~27h in Feb 2027", "2027-02-10", "~28h in Mar 2027"]);
    const feb = items[2];
    expect("month" in feb && feb.date).toBe("2027-02-01");
  });
});
