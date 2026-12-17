//! A bare binary plan file ("SHB1"), to time against today's JSON file. Layout, little endian:
//!
//!   "SHB1" | u32 node count | u32 head index | u32 string count
//!   u32 offsets[string count + 1] | string bytes (UTF-8, every string once: keys and values)
//!   per node: u32 meta offset, u32 meta len, u32 body offset, u32 body len, u8 kind (0 full, 1 delta)
//!   u32 tree-meta offset, len | u32 log offset, len | u32 head-inputs offset, len
//!   values
//!
//! A value: tag byte, then 0 null, 1 false, 2 true, 3 int (zigzag varint), 4 f64, 5 string
//! (varint index), 6 array (varint n, values), 7 object (varint n, then key index + value).
//! The head's inputs are stored in full, so opening reads the index and one value.
use serde_json::{Map, Number, Value};
use std::collections::HashMap;

#[derive(Default)]
struct Strings {
  ids: HashMap<String, u32>,
  list: Vec<String>,
}
impl Strings {
  fn id(&mut self, s: &str) -> u32 {
    if let Some(&i) = self.ids.get(s) {
      return i;
    }
    let i = self.list.len() as u32;
    self.ids.insert(s.to_owned(), i);
    self.list.push(s.to_owned());
    i
  }
}

fn varint(out: &mut Vec<u8>, mut v: u64) {
  while v >= 0x80 {
    out.push((v as u8) | 0x80);
    v >>= 7;
  }
  out.push(v as u8);
}

fn put(out: &mut Vec<u8>, s: &mut Strings, v: &Value) {
  match v {
    Value::Null => out.push(0),
    Value::Bool(b) => out.push(if *b { 2 } else { 1 }),
    Value::Number(n) => {
      if let Some(i) = n.as_i64().filter(|i| i.unsigned_abs() < (1 << 53)) {
        out.push(3);
        varint(out, ((i << 1) ^ (i >> 63)) as u64);
      } else {
        out.push(4);
        out.extend_from_slice(&n.as_f64().unwrap().to_le_bytes());
      }
    }
    Value::String(x) => {
      out.push(5);
      varint(out, s.id(x) as u64);
    }
    Value::Array(a) => {
      out.push(6);
      varint(out, a.len() as u64);
      for x in a {
        put(out, s, x);
      }
    }
    Value::Object(o) => {
      out.push(7);
      varint(out, o.len() as u64);
      for (k, x) in o {
        varint(out, s.id(k) as u64);
        put(out, s, x);
      }
    }
  }
}

/// today's v3 JSON file (+ the head's inputs in full) → SHB1 bytes
pub fn encode(file: &Value, head_inputs: &Value) -> Vec<u8> {
  let mut s = Strings::default();
  let mut vals: Vec<u8> = vec![];
  let mut span = |vals: &mut Vec<u8>, s: &mut Strings, v: &Value| -> (u32, u32) {
    let at = vals.len();
    put(vals, s, v);
    (at as u32, (vals.len() - at) as u32)
  };
  let tree = &file["tree"];
  let nodes = tree["nodes"].as_object().unwrap();
  let head = tree["head"].as_str().unwrap();
  let mut index: Vec<(u32, u32, u32, u32, u8)> = vec![];
  let mut head_i = 0;
  for (i, (id, n)) in nodes.iter().enumerate() {
    if id == head {
      head_i = i as u32;
    }
    let mut meta = n.as_object().unwrap().clone();
    let (kind, body) = match (meta.remove("inputs"), meta.remove("d")) {
      (Some(b), _) => (0u8, b),
      (None, Some(d)) => (1u8, d),
      _ => (1u8, Value::Null),
    };
    let m = span(&mut vals, &mut s, &Value::Object(meta));
    let b = span(&mut vals, &mut s, &body);
    index.push((m.0, m.1, b.0, b.1, kind));
  }
  let mut tmeta: Map<String, Value> = tree.as_object().unwrap().clone();
  tmeta.remove("nodes");
  let t = span(&mut vals, &mut s, &Value::Object(tmeta));
  let l = span(&mut vals, &mut s, &file["log"]);
  let h = span(&mut vals, &mut s, head_inputs);

  let mut out = b"SHB1".to_vec();
  for x in [index.len() as u32, head_i, s.list.len() as u32] {
    out.extend_from_slice(&x.to_le_bytes());
  }
  let mut off = 0u32;
  for st in &s.list {
    out.extend_from_slice(&off.to_le_bytes());
    off += st.len() as u32;
  }
  out.extend_from_slice(&off.to_le_bytes());
  for st in &s.list {
    out.extend_from_slice(st.as_bytes());
  }
  for (a, b, c, d, k) in &index {
    for x in [a, b, c, d] {
      out.extend_from_slice(&x.to_le_bytes());
    }
    out.push(*k);
  }
  for x in [t.0, t.1, l.0, l.1, h.0, h.1] {
    out.extend_from_slice(&x.to_le_bytes());
  }
  out.extend_from_slice(&vals);
  out
}

/// An open SHB1 file: the index read, the strings left as bytes until a value needs one.
pub struct Shb<'a> {
  buf: &'a [u8],
  str_offs: usize,
  str_bytes: usize,
  pub nodes: usize,
  pub head: usize,
  index: usize,
  tail: usize,
  vals: usize,
}

fn u32at(b: &[u8], at: usize) -> u32 {
  u32::from_le_bytes(b[at..at + 4].try_into().unwrap())
}

impl<'a> Shb<'a> {
  pub fn open(buf: &'a [u8]) -> Shb<'a> {
    assert_eq!(&buf[..4], b"SHB1");
    let nodes = u32at(buf, 4) as usize;
    let head = u32at(buf, 8) as usize;
    let nstr = u32at(buf, 12) as usize;
    let str_offs = 16;
    let str_bytes = str_offs + 4 * (nstr + 1);
    let index = str_bytes + u32at(buf, str_offs + 4 * nstr) as usize;
    let tail = index + nodes * 17;
    Shb { buf, str_offs, str_bytes, nodes, head, index, tail, vals: tail + 24 }
  }
  fn string(&self, i: usize) -> &'a str {
    let a = u32at(self.buf, self.str_offs + 4 * i) as usize;
    let b = u32at(self.buf, self.str_offs + 4 * i + 4) as usize;
    std::str::from_utf8(&self.buf[self.str_bytes + a..self.str_bytes + b]).unwrap()
  }
  fn varint(&self, at: &mut usize) -> u64 {
    let (mut v, mut shift) = (0u64, 0);
    loop {
      let b = self.buf[*at];
      *at += 1;
      v |= ((b & 0x7f) as u64) << shift;
      if b < 0x80 {
        return v;
      }
      shift += 7;
    }
  }
  fn value(&self, at: &mut usize) -> Value {
    let tag = self.buf[*at];
    *at += 1;
    match tag {
      0 => Value::Null,
      1 => Value::Bool(false),
      2 => Value::Bool(true),
      3 => {
        let z = self.varint(at);
        Value::Number(Number::from(((z >> 1) as i64) ^ -((z & 1) as i64)))
      }
      4 => {
        let f = f64::from_le_bytes(self.buf[*at..*at + 8].try_into().unwrap());
        *at += 8;
        Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null)
      }
      5 => Value::String(self.string(self.varint(at) as usize).to_owned()),
      6 => {
        let n = self.varint(at) as usize;
        Value::Array((0..n).map(|_| self.value(at)).collect())
      }
      7 => {
        let n = self.varint(at) as usize;
        let mut m = Map::with_capacity(n);
        for _ in 0..n {
          let k = self.string(self.varint(at) as usize).to_owned();
          m.insert(k, self.value(at));
        }
        Value::Object(m)
      }
      t => panic!("bad tag {t}"),
    }
  }
  fn value_at(&self, off: u32) -> Value {
    let mut at = self.vals + off as usize;
    self.value(&mut at)
  }
  fn tail(&self, k: usize) -> u32 {
    u32at(self.buf, self.tail + 4 * k)
  }
  pub fn head_inputs(&self) -> Value {
    self.value_at(self.tail(4))
  }
  pub fn tree_meta(&self) -> Value {
    self.value_at(self.tail(0))
  }
  pub fn log(&self) -> Value {
    self.value_at(self.tail(2))
  }
  /// node i: its meta and its body (full inputs or the delta from its parent)
  pub fn node(&self, i: usize) -> (Value, Value) {
    let r = self.index + 17 * i;
    (self.value_at(u32at(self.buf, r)), self.value_at(u32at(self.buf, r + 8)))
  }
}
