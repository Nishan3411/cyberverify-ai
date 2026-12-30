import type { GraphData } from "./api";

export interface Spot { x: number; y: number }
/**
 * Topics are discs that push each other apart and are pulled together by the links between them. Documents fill
 * their disc in a sunflower pattern, one source after another. The same data gives the same map every time.
 */
export function place(data: GraphData, tall = false): { docs: Spot[]; topics: (Spot & { name: string; r: number; n: number })[] } {
  const names = [...new Set(data.documents.map((d) => d.topic))].sort(), of = new Map(names.map((n, i) => [n, i])), GAP = 6.6;
  const n = names.map(() => 0); data.documents.forEach((d) => n[of.get(d.topic)!]!++);
  const t = names.map((name, i) => { const a = i * 2.39996, r = 60 + 22 * Math.sqrt(i) * 4; return { name, n: n[i]!, r: GAP * Math.sqrt(n[i]!) + 4, x: Math.cos(a) * r * (tall ? 0.7 : 1), y: Math.sin(a) * r * (tall ? 1 : 0.7) }; });
  const pull = names.map(() => names.map(() => 0)); for (const l of data.links) { const a = of.get(data.documents[l.a]!.topic)!, b = of.get(data.documents[l.b]!.topic)!; if (a !== b) { pull[a]![b]!++; pull[b]![a]!++; } }
  for (let step = 0; step < 500; step++) {
    const heat = 1 - step / 500;
    for (let a = 0; a < t.length; a++) for (let b = a + 1; b < t.length; b++) {
      const p = t[a]!, q = t[b]!, dx = q.x - p.x || 0.01, dy = q.y - p.y || 0.01, d = Math.hypot(dx, dy), room = p.r + q.r + 26, w = d < room ? (room - d) * 0.5 : -Math.min(d - room, 60) * 0.0016 * Math.min(12, pull[a]![b]!) * heat;
      const ux = (dx / d) * w, uy = (dy / d) * w, m = q.n / (p.n + q.n); p.x -= ux * m; p.y -= uy * m; q.x += ux * (1 - m); q.y += uy * (1 - m);
    }
    for (const p of t) { p.x *= 1 - (tall ? 0.0075 : 0.0035) * heat; p.y *= 1 - (tall ? 0.0035 : 0.0075) * heat; }
  }
  const at = names.map(() => 0), docs: Spot[] = new Array<Spot>(data.documents.length), order = data.documents.map((d, i) => ({ i, d })).sort((a, b) => (a.d.source < b.d.source ? -1 : a.d.source > b.d.source ? 1 : a.i - b.i));
  for (const { i, d } of order) { const k = of.get(d.topic)!, j = at[k]!++, r = GAP * Math.sqrt(j + 0.5), a = j * 2.39996; docs[i] = { x: t[k]!.x + Math.cos(a) * r, y: t[k]!.y + Math.sin(a) * r }; }
  return { docs, topics: t.sort((a, b) => b.n - a.n) };
}
