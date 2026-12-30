import * as THREE from "three";

export interface Data {
  archive: { sources: string[]; documents: [number, number][] };
  story: { claim: string; words: { word: string; passages: number }[]; read: number[]; evidence: { title: string; section: string; quote: string; passage: string; stance: string; source: string }[]; found: [number, number, number][] };
}
export type Keep = <T extends { dispose(): void }>(x: T) => T;

/** One card for each passage of the knowledge base. A tray holds 62 of them, a taller card opens a new document. */
export const CARD = { w: 1.02, h: 0.62, d: 0.011, gap: 0.047, tray: 62, across: 1.24, along: 3.3, columns: 14 };
const TINT: Record<string, number> = { cwe: 0x12664e, owasp: 0x2b3833, "gsa-https": 0x2b3833, "nist-800-53": 0x4f6fa8, "nist-800-218": 0x8a5a83, "nist-800-63b": 0x8a5a83 };
const PAPER = 0xfdfdf9, INK = "#141B18", SOFT = "#4C5752";

/** Where each card stands, and which one opens a document. Order and numbers come from the index itself. */
export function shelve(a: Data["archive"]) {
  const total = a.documents.reduce((n, d) => n + d[1], 0), at = new Float32Array(total * 3), opens = new Uint8Array(total), source = new Uint8Array(total), trays: { x: number; z: number; source: number; cards: number }[] = [];
  let i = 0; a.documents.forEach(([s, n]) => { opens[i] = 1; for (let k = 0; k < n; k++) source[i++] = s; });
  const count = Math.ceil(total / CARD.tray), rows = Math.ceil(count / CARD.columns);
  for (let c = 0; c < total; c++) {
    const t = Math.floor(c / CARD.tray), column = t % CARD.columns, row = Math.floor(t / CARD.columns), k = c % CARD.tray;
    const x = (column - (CARD.columns - 1) / 2) * CARD.across, z = (row - (rows - 1) / 2) * CARD.along;
    if (!k) trays.push({ x, z, source: source[c]!, cards: Math.min(CARD.tray, total - c) });
    at[c * 3] = x; at[c * 3 + 1] = 0; at[c * 3 + 2] = z + CARD.along / 2 - 0.24 - k * CARD.gap;
  }
  return { total, at, opens, source, trays, rows, depth: rows * CARD.along, width: CARD.columns * CARD.across };
}

const paint = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
};
/** Breaks text into lines, with the place of every word, so that a sentence can be marked. */
function set(g: CanvasRenderingContext2D, text: string, width: number) {
  const out: { word: string; x: number; line: number; at: number }[] = [], space = g.measureText(" ").width; let x = 0, line = 0, at = 0;
  for (const word of text.split(" ")) { const w = g.measureText(word).width; if (x + w > width && x) { x = 0; line++; } out.push({ word, x, line, at }); x += w + space; at += word.length + 1; }
  return out;
}

/** The face of a card in the archive: grey lines, because nobody can read it from there. */
export const faces = (keep: Keep, deep: boolean) => (deep ? [3, 5, 4, 6] : [5]).map((lines, k) => keep(paint(256, 156, (g) => {
  g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, 256, 156); g.fillStyle = "#9AA39D"; g.fillRect(18, 18, 70 + k * 22, 7); g.fillStyle = "#D3D7CF";
  for (let i = 0; i < lines; i++) g.fillRect(18, 42 + i * 17, i === lines - 1 ? 90 + k * 24 : 205 + ((i * 37 + k * 13) % 17), 5);
  if (!deep) return; // Between two cards it gets dark. Painted, because a shadow map is too coarse for a gap this small.
  const dark = g.createLinearGradient(0, 8, 0, 110); dark.addColorStop(0, "rgb(62 74 67 / 0)"); dark.addColorStop(1, "rgb(62 74 67 / 0.62)"); g.fillStyle = dark; g.fillRect(0, 0, 256, 156);
})));

export interface Sheet { mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; mark: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; from: THREE.Vector3; w: number; h: number }
/** A page that can be read. Text and marked sentence are those of the recorded result. */
export function sheet(e: Data["story"]["evidence"][number], letter: string, keep: Keep, small: boolean): Omit<Sheet, "from"> {
  const W = 1000, H = 1240, S = small ? 0.7 : 1, left = 84, width = W - 168, quoted = e.passage.indexOf(e.quote), font = '400 37px "Literata Variable", Georgia, serif', rows: [number, number, number][] = [];
  // A long passage starts at the first sentence from which the marked one still fits on the page.
  const before = e.passage.slice(0, quoted), starts = [0, ...[...before.matchAll(/[.:] |\n/g)].map((m) => m.index + m[0].length)], from = (start: number) => (start ? "… " : "") + e.passage.slice(start).replaceAll("\n", " "), probe = document.createElement("canvas").getContext("2d")!; probe.font = font;
  const start = starts.find((x) => { const t = from(x), end = t.length - (e.passage.length - quoted - e.quote.length); return (set(probe, t, width).findLast((l) => l.at < end)?.line ?? 0) < 17; }) ?? starts.at(-1)!, text = from(start), q0 = text.indexOf(e.quote.replaceAll("\n", " ")), q1 = q0 + e.quote.length;
  const lay = (g: CanvasRenderingContext2D, f: (words: ReturnType<typeof set>, y: (line: number) => number) => void) => { g.scale(S, S); g.font = font; f(set(g, text, width).filter((w) => w.line < 17), (line) => 316 + line * 54); };
  const map = keep(paint(W * S, H * S, (g) => { g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, W, H); lay(g, (words, y) => {
    for (const w of words) { g.fillStyle = INK; g.fillText(w.word, left + w.x, y(w.line)); if (w.at >= q0 && w.at < q1) { const end = w.x + g.measureText(w.word).width, last = rows.at(-1); if (last && last[0] === y(w.line)) last[2] = end; else rows.push([y(w.line), w.x, end]); } }
    g.fillStyle = INK; g.font = '400 38px "IBM Plex Mono", monospace'; g.fillText(`[${letter}]`, left, 118); g.font = '600 34px "Geist Variable", sans-serif'; const t = set(g, e.title, width - 110).slice(0, 14); for (const w of t) g.fillText(w.word, left + 104 + w.x, 114 + w.line * 42);
    const lines = (t.at(-1)?.line ?? 0) + 1; g.fillStyle = SOFT; g.font = '400 28px "Geist Variable", sans-serif'; g.fillText(e.section.slice(0, 54), left + 104, 114 + lines * 42);
    g.fillStyle = INK; g.fillRect(left, 244, width, 2.5);
  }); }));
  // The marker is its own layer, so it can be drawn from the first word to the last.
  const whole = rows.reduce((n, r) => n + r[2] - r[1], 0) || 1, ink = e.stance === "REFUTES" ? ["#F3CFCA", "#DE938C"] : e.stance === "SUPPORTS" ? ["#C3E4D1", "#8CC7AA"] : ["#E4E2D5", "#B5B3A2"];
  const order = keep(paint(W / 2, H / 2, (g) => { g.scale(0.5, 0.5); let done = 0; for (const [y, a, b] of rows) for (let x = a; x < b; x += 8) { g.fillStyle = `rgb(${Math.round(((done + x - a) / whole) * 235) + 10} 255 0)`; g.fillRect(left + x, y - 38, Math.min(9, b - x), 52); if (x + 8 >= b) done += b - a; } }));
  order.colorSpace = THREE.NoColorSpace; order.generateMipmaps = false; order.minFilter = THREE.LinearFilter;
  const h = 1.24, geometry = keep(new THREE.PlaneGeometry(1, h));
  const mesh = new THREE.Mesh(geometry, keep(new THREE.MeshBasicMaterial({ map, transparent: true, fog: false })));
  const mark = new THREE.Mesh(geometry, keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { order: { value: order }, drawn: { value: 0 }, fade: { value: 1 }, ink: { value: new THREE.Color(ink[0]) } },
    vertexShader: "varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    // Multiply keeps the letters dark under the marker. White means unchanged.
    fragmentShader: `uniform sampler2D order; uniform float drawn, fade; uniform vec3 ink; varying vec2 v;
      void main() { vec4 o = texture2D(order, v); float a = step(.5, o.g) * step(o.r, drawn) * fade; gl_FragColor = vec4(ink, 1.);
        #include <colorspace_fragment>
        gl_FragColor = vec4(mix(vec3(1.), gl_FragColor.rgb, a), 1.); }`,
    blending: THREE.MultiplyBlending, premultipliedAlpha: true,
  })));
  mark.renderOrder = 2; mesh.renderOrder = 1; mesh.add(mark); mark.position.z = 0.0005;
  return { mesh, mark, w: 1, h };
}

/** A strip of paper with words on it. */
export function strip(text: string, note: string, size: number, keep: Keep) {
  const probe = document.createElement("canvas").getContext("2d")!, font = `430 ${size}px "Literata Variable", Georgia, serif`; probe.font = font;
  const small = `400 ${size * 0.46}px "IBM Plex Mono", monospace`, one = probe.measureText(text).width; probe.font = small; const w = Math.ceil(Math.max(one, note ? probe.measureText(note).width : 0) + size * 1.5), h = Math.round(note ? size * 2.7 : size * 2.1);
  const map = keep(paint(w, h, (g) => { g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, w, h); g.strokeStyle = INK; g.lineWidth = 2.5; g.strokeRect(1.25, 1.25, w - 2.500, h - 2.500); g.fillStyle = INK; g.font = font; g.textBaseline = "alphabetic"; g.fillText(text, size * 0.75, size * 1.36); if (note) { g.fillStyle = SOFT; g.font = small; g.fillText(note, size * 0.77, size * 2.17); } }));
  const mesh = new THREE.Mesh(keep(new THREE.PlaneGeometry(w / h, 1)), keep(new THREE.MeshBasicMaterial({ map, transparent: true, fog: false })));
  mesh.renderOrder = 4; return { mesh, ratio: w / h };
}

export async function world(data: Data, keep: Keep, breathe: () => Promise<void>) {
  const s = shelve(data.archive), root = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), found = new Set(data.story.found.map((f) => f[0])), colour = new THREE.Color(), tint = data.archive.sources.map((k) => TINT[k] ?? 0x2b3833);
  const wobble = (i: number) => (Math.sin(i * 127.1) * 43758.5453) % 1, pose = (i: number, out: THREE.Matrix4) => { e.set(-0.2 - wobble(i) * 0.035, wobble(i + 9) * 0.02, wobble(i + 5) * 0.012); return out.compose(p.set(s.at[i * 3]! + wobble(i + 3) * 0.022, CARD.h / 2 + 0.05 + wobble(i + 7) * 0.012, s.at[i * 3 + 2]!), q.setFromEuler(e), one); };
  const plain = keep(new THREE.BoxGeometry(CARD.w, CARD.h, CARD.d)), textures = faces(keep, true), groups: number[][] = [[], [], [], []];
  for (let i = 0; i < s.total; i++) if (!found.has(i)) groups[(i * 7) % 4]!.push(i);
  groups.forEach((list, k) => {
    const mesh = new THREE.InstancedMesh(plain, keep(new THREE.MeshLambertMaterial({ color: PAPER, map: textures[k]! })), list.length); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    list.forEach((i, n) => { mesh.setMatrixAt(n, pose(i, m)); const v = 0.955 + (wobble(i + 1) + 1) * 0.022; mesh.setColorAt(n, colour.setRGB(v, v, v * 0.99)); }); keep(mesh); root.add(mesh);
  });
  await breathe();
  // The tab of the first card of each document, moved along so that neighbours stay visible.
  const first: number[] = []; for (let i = 0; i < s.total; i++) if (s.opens[i] && !found.has(i)) first.push(i);
  const tabs = new THREE.InstancedMesh(keep(new THREE.BoxGeometry(0.2, 0.1, CARD.d * 1.2)), keep(new THREE.MeshLambertMaterial({ color: 0xffffff })), first.length); tabs.castShadow = true; tabs.frustumCulled = false; const up = new THREE.Matrix4();
  first.forEach((i, n) => { tabs.setMatrixAt(n, pose(i, m).multiply(up.makeTranslation(-0.38 + (n % 5) * 0.19, CARD.h / 2 + 0.045, 0))); tabs.setColorAt(n, colour.setHex(tint[s.source[i]!]!)); }); keep(tabs); root.add(tabs);
  // Trays
  const wood = keep(new THREE.MeshLambertMaterial({ color: 0xd9dcd2 })), parts: [number, number, number, number, number, number][] = [[CARD.across - 0.06, 0.05, CARD.along - 0.16, 0, 0.025, 0], [0.035, 0.3, CARD.along - 0.16, -(CARD.across - 0.09) / 2, 0.15, 0], [0.035, 0.3, CARD.along - 0.16, (CARD.across - 0.09) / 2, 0.15, 0], [CARD.across - 0.06, 0.4, 0.05, 0, 0.2, CARD.along / 2 - 0.08]];
  for (const [w, h, d, x, y, z] of parts) { const mesh = new THREE.InstancedMesh(keep(new THREE.BoxGeometry(w, h, d)), wood, s.trays.length); s.trays.forEach((t, i) => mesh.setMatrixAt(i, m.makeTranslation(t.x + x, y, t.z + z))); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; keep(mesh); root.add(mesh); }
  const plate = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(0.42, 0.15)), keep(new THREE.MeshLambertMaterial({ color: 0xffffff })), s.trays.length); s.trays.forEach((t, i) => { plate.setMatrixAt(i, m.makeTranslation(t.x, 0.21, t.z + CARD.along / 2 - 0.052)); plate.setColorAt(i, colour.setHex(tint[t.source]!)); }); plate.frustumCulled = false; keep(plate); root.add(plate);
  await breathe();
  return { s, root, pose, plain };
}
