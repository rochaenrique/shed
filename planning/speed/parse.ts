// The LP text buildModel writes, read back into rows, bounds and objective coefficients.
export interface Row {
  name: string;
  terms: [number, string][];
  op: "<=" | ">=" | "=";
  rhs: number;
}
export interface ParsedLP {
  obj: Map<string, number>;
  rows: Row[];
  byName: Map<string, Row>;
  lo: Map<string, number>;
  hi: Map<string, number>;
  ints: Set<string>;
  bins: Set<string>;
}

const TERM = /([+-])?\s*(\d+(?:\.\d+)?)?\s*([A-Za-z_][\w]*)/g;
function terms(expr: string): [number, string][] {
  const out: [number, string][] = [];
  TERM.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TERM.exec(expr))) out.push([(m[1] === "-" ? -1 : 1) * (m[2] === undefined ? 1 : Number(m[2])), m[3]]);
  return out;
}

export function parseLP(lp: string): ParsedLP {
  const p: ParsedLP = { obj: new Map(), rows: [], byName: new Map(), lo: new Map(), hi: new Map(), ints: new Set(), bins: new Set() };
  let sec = "";
  let objText = "";
  for (const line of lp.split("\n")) {
    const t = line.trim();
    if (["Minimize", "Subject To", "Bounds", "General", "Binary", "End"].includes(t)) {
      sec = t;
      continue;
    }
    if (!t) continue;
    if (sec === "Minimize") objText += " " + t.replace(/^obj:/, "");
    else if (sec === "Subject To") {
      const m = /^(\S+):\s*(.*?)\s*(<=|>=|=)\s*(-?[\d.]+)$/.exec(t);
      if (!m) throw new Error(`row? ${t}`);
      const row: Row = { name: m[1], terms: terms(m[2]), op: m[3] as Row["op"], rhs: Number(m[4]) };
      p.rows.push(row);
      p.byName.set(row.name, row);
    } else if (sec === "Bounds") {
      let m: RegExpExecArray | null;
      if ((m = /^(-?[\d.]+)\s*<=\s*(\S+)\s*<=\s*(-?[\d.]+)$/.exec(t))) {
        p.lo.set(m[2], Number(m[1]));
        p.hi.set(m[2], Number(m[3]));
      } else if ((m = /^(\S+)\s*=\s*(-?[\d.]+)$/.exec(t))) {
        p.lo.set(m[1], Number(m[2]));
        p.hi.set(m[1], Number(m[2]));
      } else if ((m = /^(-?[\d.]+)\s*<=\s*(\S+)$/.exec(t))) p.lo.set(m[2], Number(m[1]));
      else throw new Error(`bound? ${t}`);
    } else if (sec === "General") for (const v of t.split(/\s+/)) p.ints.add(v);
    else if (sec === "Binary") for (const v of t.split(/\s+/)) p.bins.add(v);
  }
  for (const [c, v] of terms(objText)) p.obj.set(v, (p.obj.get(v) ?? 0) + c);
  return p;
}
