/** Event categories are free text; each gets a stable colour from its name. */
const COLORS = ["#94a3b8", "#c084fc", "#f87171", "#2dd4bf", "#facc15", "#fb7185", "#818cf8", "#a8a29e"];
const KNOWN: Record<string, string> = { class: "#94a3b8", exam: "#f87171", meeting: "#c084fc", travel: "#2dd4bf", commute: "#a8a29e", ride: "#facc15", sport: "#facc15" };

export function categoryColor(category: string): string {
  const k = category.trim().toLowerCase();
  if (KNOWN[k]) return KNOWN[k];
  let h = 0;
  for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}
