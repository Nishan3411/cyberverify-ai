import * as THREE from "three";
import { CARD, faces, sheet, shelve, strip, world, type Data } from "./world";

export interface Mark { x: number; y: number; show: number }
export interface Scene { set(s: number, now?: boolean): void; pointer(x: number, y: number): void; resize(): void; run(on: boolean): void; dispose(): void }
interface Options { still: boolean; small: boolean; anchor(): { x: number; y: number }; onReady(): void; onFrame(marks: Mark[], s: number): void }

const { clamp, lerp, smoothstep, degToRad } = THREE.MathUtils;
const at = (list: number[], s: number) => { const i = clamp(Math.floor(s), 0, list.length - 2), t = smoothstep(s - i, 0.05, 0.95); return lerp(list[i]!, list[i + 1]!, t); };
const between = (s: number, a: number, b: number, c = 99, d = 100) => smoothstep(s, a, b) * (1 - smoothstep(s, c, d));

//             hero  sentence words archive keyword meaning read  answer
const AROUND = [-24, -30,     -34,  -52,    -27,    22,     8,    0];
const ABOVE =  [23,  20,      19,   47,     33,     31,     24,   22];
const AWAY =   [25,  21,      19,   66,     25,     25,     21,   22];
const ACROSS = [2,   0.5,     0,    0,      0,      0,      0,    0];   // the point that the camera looks at
const DEEP =   [6,   9,       10,   0,      2,      2,      8,    10];
const NEAR =   [19,  13,      10,   64,     22,     22,     6,    3];   // where the paper-white mist starts and ends
const FAR =    [44,  34,      30,   130,     50,     50,     27,   22];
/** The labels of the six sources stand in this order in the page. */
export const ORDER = ["owasp", "cwe", "nist-800-53", "nist-800-218", "nist-800-63b", "gsa-https"];
const VIEW = 30, HOLD = 4, PAGE = 0xf8f8f4;
const breathe = () => new Promise<void>((ok) => setTimeout(ok));

export async function createScene(canvas: HTMLCanvasElement, data: Data, o: Options): Promise<Scene> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NoToneMapping; renderer.setClearColor(PAGE);
  // Asking a shader for errors makes the page wait for it.
  renderer.debug.checkShaderErrors = process.env.NODE_ENV !== "production";
  renderer.shadowMap.enabled = !o.small; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  const junk: { dispose(): void }[] = [renderer], keep = <T extends { dispose(): void }>(x: T): T => { junk.push(x); return x; };
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(VIEW, 1, 0.1, 140), fog = (scene.fog = new THREE.Fog(PAGE, 20, 50)); scene.add(camera);
  await Promise.all(['430 60px "Literata Variable"', '600 34px "Geist Variable"', '400 30px "IBM Plex Mono"'].map((f) => document.fonts.load(f))).catch(() => {});
  await breathe();
  const w = await world(data, keep, breathe); scene.add(w.root);
  const sun = new THREE.DirectionalLight(0xfffaf0, 1.9); sun.position.set(-13, 24, 17); sun.castShadow = !o.small; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 70 }); scene.add(sun, new THREE.HemisphereLight(0xffffff, 0xcfd8cc, 2.1));
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2)), keep(new THREE.ShadowMaterial({ color: 0x26352d, opacity: 0.2 }))); floor.receiveShadow = true; scene.add(floor);
  await breathe();

  // The 85 cards that either search finds can move.
  const found = data.story.found, read = data.story.read, m = new THREE.Matrix4(), up = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  const finds = new THREE.InstancedMesh(w.plain, keep(new THREE.MeshLambertMaterial({ map: faces(keep, false)[0]! })), found.length); finds.castShadow = true; finds.frustumCulled = false; keep(finds); scene.add(finds);
  const paper = new THREE.Color(0xfdfdf9), byWord = new THREE.Color(0xe3c98f), byMeaning = new THREE.Color(0x8fd0b0), tone = new THREE.Color(), rest = found.map((f) => w.pose(f[0], m).clone()), tops = rest.map((r) => new THREE.Vector3(0, CARD.h / 2, 0).applyMatrix4(r));

  // One thread for each find of each search. The curve is made on the graphics card, because its start follows the camera.
  const STEPS = 26, ends: number[] = [], along: number[] = [], what: number[] = []; const threads: [number, number, number][] = [];
  found.forEach(([, word, meaning], i) => { if (word) threads.push([i, 0, word]); if (meaning) threads.push([i, 1, meaning]); });
  for (const [i, kind, rank] of threads) for (let k = 0; k < STEPS; k++) for (const t of [k / STEPS, (k + 1) / STEPS]) { ends.push(tops[i]!.x, tops[i]!.y, tops[i]!.z); along.push(t); what.push(kind, rank / 50, read.includes(found[i]![0]) ? 1 : 0); }
  const web = keep(new THREE.BufferGeometry()); web.setAttribute("position", new THREE.Float32BufferAttribute(ends, 3)); web.setAttribute("t", new THREE.Float32BufferAttribute(along, 1)); web.setAttribute("what", new THREE.Float32BufferAttribute(what, 3));
  const line = keep(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { from: { value: new THREE.Vector3() }, word: { value: 0 }, meaning: { value: 0 }, high: { value: new THREE.Vector2() }, show: { value: 1 }, time: { value: 0 }, only: { value: 0 } },
    vertexShader: `attribute float t; attribute vec3 what; uniform vec3 from; uniform float word, meaning, show, only, time; uniform vec2 high; varying float a; varying float k;
      void main() { float on = mix(word, meaning, what.x), reach = clamp(on * 1.6 - what.y * .6, 0., 1.); vec3 to = position + vec3(0., mix(high.x, high.y, what.x), 0.);
        vec3 bend = vec3(mix(from.x, to.x, .7), mix(to.y, from.y, .55) + .5, mix(from.z, to.z, .7)); float u = min(t, reach); vec3 c = mix(mix(from, bend, u), mix(bend, to, u), u);
        a = step(t, reach + .001) * show * mix(.34 + .5 * (1. - what.y), what.z, only) * (.75 + .25 * sin(t * 9. - time * 1.6 + what.y * 40.)); k = what.x; gl_Position = projectionMatrix * viewMatrix * vec4(c, 1.); }`,
    fragmentShader: `varying float a; varying float k; void main() { gl_FragColor = vec4(mix(vec3(.62, .40, .08), vec3(.07, .40, .31), k), a); }`,
  }));
  const cloth = new THREE.LineSegments(web, line); cloth.frustumCulled = false; cloth.renderOrder = 1; scene.add(cloth);

  // Paper in front of the camera: the claim, its words, and the five passages that are read.
  const hand = new THREE.Group(); camera.add(hand); const size = o.small ? 40 : 48;
  const claim = strip(data.story.claim, "", o.small ? 34 : 40, keep), words = data.story.words.map((x) => strip(x.word, `${x.passages.toLocaleString("en")} passages`, size, keep)); hand.add(claim.mesh, ...words.map((x) => x.mesh));
  await breathe();
  const pages: ReturnType<typeof sheet>[] = []; for (const [i, e] of data.story.evidence.entries()) { const s = sheet(e, "ABCDE"[i]!, keep, o.small); pages.push(s); scene.add(s.mesh); s.mesh.visible = false; s.mark.visible = true; await breathe(); }
  const edge = pages.map((s) => { const g = keep(new THREE.EdgesGeometry(s.mesh.geometry)), l = new THREE.LineSegments(g, keep(new THREE.LineBasicMaterial({ color: 0x141b18, transparent: true, fog: false }))); l.renderOrder = 3; s.mesh.add(l); return l; });
  const home = read.map((i) => found.findIndex((f) => f[0] === i));

  let W = 1, H = 1, goal = 0, s = 0, going = false, frame = 0, last = 0, clock = 0, px = 0, py = 0, sx = 0, sy = 0, ratio = 1, slow = 0, count = 0, moved = true, dead = false, ready = false;
  const eye = new THREE.Vector3(), look = new THREE.Vector3(), from = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), turn = new THREE.Euler();
  /** Puts something in front of the camera. x and y are shares of the window, measured from its middle. */
  const tall = () => 2 * HOLD * Math.tan(degToRad(camera.fov / 2)), wide = () => tall() * (W / H);
  const put = (mesh: THREE.Object3D, x: number, y: number, height: number, show: number, z = 0) => { mesh.visible = show > 0.01; mesh.position.set(x * wide(), y * tall(), -HOLD + z); mesh.scale.setScalar(height * tall()); ((mesh as THREE.Mesh).material as THREE.Material).opacity = show; };

  const aim = () => {
    const narrow = W / H < 0.95, f = degToRad(at(AROUND, s) + sx * 2.2), e = degToRad(at(ABOVE, s) - sy * 1.4), far = at(AWAY, s) * (narrow ? lerp(1, 1.35, between(s, 2.2, 3, 5.2, 6)) : 1);
    look.set(at(ACROSS, s), 0, at(DEEP, s)); eye.set(Math.sin(f) * Math.cos(e), Math.sin(e), Math.cos(f) * Math.cos(e)).multiplyScalar(far).add(look); camera.position.copy(eye); camera.lookAt(look);
    camera.aspect = W / H;
    // The text stands on the left, or below on a narrow window, so the picture moves out of its way.
    const dx = narrow ? 0 : -W * 0.15, dy = narrow ? H * lerp(-0.2, 0.14, smoothstep(s, 0.05, 0.9)) : -H * 0.03 * (1 - smoothstep(s, 0, 1)); camera.setViewOffset(W, H, dx, dy, W, H); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const grow = narrow ? 1.35 : 1; fog.near = at(NEAR, s) * grow; fog.far = at(FAR, s) * grow;
  };
  const pose = () => {
    const narrow = W / H < 0.95, cx = narrow ? 0 : 0, cy = 0;
    // The claim
    const cw = narrow ? 0.9 : 0.54, ch = (cw * wide()) / claim.ratio / tall(), upper = narrow ? 0.232 : 0.36, high = narrow ? 0.16 : 0.2;
    const rise = at([0.05, 0, high, upper, upper, upper, upper + (narrow ? 0 : 0.02), upper + 0.1], s), shrink = at([1, 1, 1, 0.86, 0.86, 0.86, 0.86, 0.7], s);
    put(claim.mesh, cx, cy + rise, ch * shrink, between(s, 0.45, 0.8, 6.3, 6.7));
    words.forEach((x, i) => {
      const per = narrow ? 3 : 4, row = Math.floor(i / per), inRow = Math.min(per, words.length - row * per), h = narrow ? 0.062 : 0.108, k = between(s, 1.35 + i * 0.05, 1.75 + i * 0.05), gone = smoothstep(s, 2.3 + i * 0.03, 2.65 + i * 0.03), step = narrow ? 0.31 : 0.152;
      put(x.mesh, cx + ((i % per) - (inRow - 1) / 2) * step * k, cy + high - (narrow ? 0.09 : 0.17) * k - row * (narrow ? 0.085 : 0.15) * k - gone * 0.3, h * lerp(0.7, 1, k), k * (1 - gone), 0.01 + i * 0.001);
    });
    // Where the threads begin: at the box on the first screen, later at the lower edge of the claim.
    const start = o.anchor(); a.set((start.x / W) * 2 - 1, 1 - (start.y / H) * 2, 0.9).unproject(camera).sub(camera.position).normalize().multiplyScalar(narrow ? 9 : 7).add(camera.position);
    b.set(cx * wide(), (cy + rise - (ch * shrink) / 2) * tall(), -HOLD - 0.02).applyMatrix4(camera.matrixWorld); from.lerpVectors(a, b, smoothstep(s, 0.35, 0.8));
    const word = Math.max(1 - smoothstep(s, 0.25, 0.7), between(s, 3.2, 3.95)), meaning = Math.max(1 - smoothstep(s, 0.25, 0.7), between(s, 4.2, 4.95)), five = smoothstep(s, 5.1, 5.6), lift = 0.74;
    line.uniforms.from!.value.copy(from); line.uniforms.word!.value = word; line.uniforms.meaning!.value = meaning; line.uniforms.only!.value = five; line.uniforms.show!.value = (s < 0.75 ? 0.8 : 1) * (1 - smoothstep(s, 5.6, 5.95)); cloth.visible = line.uniforms.show!.value > 0.01 && (word > 0 || meaning > 0); line.uniforms.high!.value.set(lift * word, lift * Math.max(word * 0, meaning));
    found.forEach(([, k, n], i) => {
      const up1 = k ? clamp(word * 1.6 - (k / 50) * 0.6, 0, 1) : 0, up2 = n ? clamp(meaning * 1.6 - (n / 50) * 0.6, 0, 1) : 0, u = Math.max(up1, up2), chosen = home.indexOf(i), stay = chosen < 0 ? 1 - five : 1 - smoothstep(s, 5.45, 5.5);
      m.copy(rest[i]!).multiply(up.makeTranslation(0, lift * u * stay, 0)); if (chosen >= 0 && s > 5.48) m.scale(one.setScalar(0.0001)); one.set(1, 1, 1); finds.setMatrixAt(i, m);
      tone.copy(paper); if (up1) tone.lerp(byWord, up1 * stay); if (up2) tone.lerp(byMeaning, up2 * stay * (up1 ? 0.6 : 1)); finds.setColorAt(i, tone);
    });
    finds.instanceMatrix.needsUpdate = true; if (finds.instanceColor) finds.instanceColor.needsUpdate = true;
    // The five pages: out of their tray, side by side, then the first one in front.
    const leave = (i: number) => smoothstep(s, 5.42 + i * 0.05, 5.86 + i * 0.03), final = smoothstep(s, 6.12, 6.85);
    pages.forEach((g, i) => {
      const k = leave(i), mesh = g.mesh; mesh.visible = k > 0; if (!k) return;
      rest[home[i]!]!.decompose(a, qa, p); a.y += lift; const spread = narrow ? 0.172 : 0.118, w1 = (narrow ? 0.3 : 0.132) * wide(), w2 = narrow ? 0.66 * wide() : Math.min(0.42 * wide(), (0.84 * tall()) / g.h);
      const x1 = narrow ? (i < 3 ? i - 1 : i - 3.5) * 0.315 : cx + (i - 2) * spread, y1 = narrow ? (i < 3 ? 0.095 : -0.09) : cy - 0.04 - Math.abs(i - 2) * 0.012, x2 = cx + (i ? (narrow ? 0.022 : 0.026) * i : 0) - (narrow ? 0.04 : 0.02), y2 = cy + (i ? 0.011 * i : 0) - (narrow ? 0.02 : 0.03);
      b.set(lerp(x1, x2, final) * wide(), lerp(y1, y2, final) * tall(), -HOLD - lerp(Math.abs(i - 2) * 0.03, i * 0.05, final)).applyMatrix4(camera.matrixWorld);
      qb.copy(camera.quaternion).multiply(q.setFromEuler(turn.set(0, 0, lerp((2 - i) * 0.018, -i * 0.022, final)))); mesh.position.lerpVectors(a, b, k); mesh.position.y += Math.sin(k * Math.PI) * 1.2; mesh.quaternion.slerpQuaternions(qa, qb, k); mesh.scale.setScalar(lerp(CARD.w * 0.8, lerp(w1, w2, final), k));
      mesh.renderOrder = 10 + (5 - i) * 4; g.mark.renderOrder = mesh.renderOrder + 1; edge[i]!.renderOrder = mesh.renderOrder + 2; mesh.material.depthTest = g.mark.material.depthTest = (edge[i]!.material as THREE.Material).depthTest = k < 0.6;
      mesh.material.opacity = Math.min(1, k * 6); g.mark.material.uniforms.drawn!.value = clamp((s - 5.86 - i * 0.03) / 0.26, 0, 1);
    });
  };
  const marks: Mark[] = [], middle = shelve(data.archive), names = ORDER.map((k) => data.archive.sources.indexOf(k)).map((i) => { const t = middle.trays.filter((x) => x.source === i); const c = new THREE.Vector3(); (t.length ? t : middle.trays.slice(-1)).forEach((x) => c.add(p.set(x.x, 0, x.z))); return c.divideScalar(Math.max(1, t.length)); });
  const tell = () => { names.forEach((n, i) => { p.copy(n).setY(1).project(camera); marks[i] = { x: ((p.x + 1) / 2) * W, y: ((1 - p.y) / 2) * H, show: between(s, 2.7, 2.95, 3.15, 3.4) }; }); o.onFrame(marks, s); };
  const render = () => { aim(); pose(); if (moved && !o.small) { renderer.shadowMap.needsUpdate = true; moved = false; } renderer.render(scene, camera); tell(); };
  const tick = (now: number) => {
    if (!going) return;
    frame = requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; clock += dt;
    const before = s; s = o.still ? goal : THREE.MathUtils.damp(s, goal, 6.5, dt); if (Math.abs(s - goal) < 0.0005) s = goal;
    if (s !== before && (s < 0.8 || s > 3.1) && s < 6) moved = true; // only then a card moves
    sx = THREE.MathUtils.damp(sx, px, 3, dt); sy = THREE.MathUtils.damp(sy, py, 3, dt); line.uniforms.time!.value = o.still ? 0 : clock;
    // Fewer pixels when a slow machine falls behind.
    if (dt > 0.024) slow++; if (++count >= 90) { if (slow > 40 && ratio > 1) { ratio = Math.max(1, ratio - 0.35); resize(); } slow = count = 0; }
    render();
  };
  const resize = () => { const r = canvas.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height); renderer.setPixelRatio(Math.min(devicePixelRatio, ratio)); renderer.setSize(W, H, false); if (ready && !going && !dead) render(); };
  ratio = Math.min(devicePixelRatio, 2); resize(); aim(); pose();
  // Nothing is drawn before the shaders are ready: the first frame would wait for them, and so would the page.
  for (const g of pages) g.mesh.visible = true; claim.mesh.visible = true;
  await renderer.compileAsync(scene, camera); ready = true;
  for (const g of pages) { renderer.initTexture(g.mesh.material.map!); await breathe(); }
  render(); o.onReady();
  return {
    set(v, now) { goal = v; if (now) { s = v; moved = true; } if (o.still || !going) { s = v; moved = true; if (ready) render(); } },
    pointer(x, y) { if (!o.still) { px = x; py = y; } },
    resize,
    run(on) { if (on === going) return; if (on && o.still) { render(); return; } going = on; if (on) { last = performance.now(); frame = requestAnimationFrame(tick); } else cancelAnimationFrame(frame); },
    dispose() { dead = true; going = false; cancelAnimationFrame(frame); for (const x of junk) x.dispose(); },
  };
}
