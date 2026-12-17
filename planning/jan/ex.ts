import { EXAMPLES } from "../../src/core/examples";
const p = EXAMPLES.find((e) => e.id === "semester")!.make("2026-12-07");
console.log(p.events.map((e) => `${e.id} ${e.title} ${e.project ?? "-"} ${e.weekdays} ${e.start}`).join("\n"));
console.log(p.horizon, p.locks.length, p.eventChanges.length);
