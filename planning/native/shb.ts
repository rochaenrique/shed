/** SHB1 read in the page (format: planning/native/bench/src/store.rs). Strings are decoded once, when first used. */
export class Shb {
  private dv: DataView;
  private td = new TextDecoder();
  private strs: (string | undefined)[];
  private strOffs: number;
  private strBytes: number;
  readonly nodes: number;
  readonly head: number;
  private index: number;
  private tail: number;
  private vals: number;
  private at = 0;
  constructor(private buf: Uint8Array) {
    this.dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    if (this.td.decode(buf.subarray(0, 4)) !== "SHB1") throw new Error("not an SHB1 file");
    this.nodes = this.u32(4);
    this.head = this.u32(8);
    const n = this.u32(12);
    this.strs = new Array(n);
    this.strOffs = 16;
    this.strBytes = 16 + 4 * (n + 1);
    this.index = this.strBytes + this.u32(16 + 4 * n);
    this.tail = this.index + this.nodes * 17;
    this.vals = this.tail + 24;
  }
  private u32(at: number) {
    return this.dv.getUint32(at, true);
  }
  private str(i: number): string {
    let s = this.strs[i];
    if (s === undefined) {
      const a = this.u32(this.strOffs + 4 * i), b = this.u32(this.strOffs + 4 * i + 4);
      s = this.strs[i] = this.td.decode(this.buf.subarray(this.strBytes + a, this.strBytes + b));
    }
    return s;
  }
  private varint(): number {
    let v = 0, mul = 1, b: number;
    do {
      b = this.buf[this.at++];
      v += (b & 0x7f) * mul;
      mul *= 128;
    } while (b >= 0x80);
    return v;
  }
  private value(): unknown {
    switch (this.buf[this.at++]) {
      case 0: return null;
      case 1: return false;
      case 2: return true;
      case 3: { const z = this.varint(); return z % 2 ? -(z + 1) / 2 : z / 2; }
      case 4: { const f = this.dv.getFloat64(this.at, true); this.at += 8; return f; }
      case 5: return this.str(this.varint());
      case 6: { const n = this.varint(); const a = new Array(n); for (let i = 0; i < n; i++) a[i] = this.value(); return a; }
      case 7: { const n = this.varint(); const o: Record<string, unknown> = {}; for (let i = 0; i < n; i++) { const k = this.str(this.varint()); o[k] = this.value(); } return o; }
      default: throw new Error("bad tag");
    }
  }
  private valueAt(off: number) {
    this.at = this.vals + off;
    return this.value();
  }
  headInputs() { return this.valueAt(this.u32(this.tail + 16)); }
  treeMeta() { return this.valueAt(this.u32(this.tail)); }
  log() { return this.valueAt(this.u32(this.tail + 8)); }
  node(i: number): [unknown, unknown] {
    const r = this.index + 17 * i;
    return [this.valueAt(this.u32(r)), this.valueAt(this.u32(r + 8))];
  }
}
