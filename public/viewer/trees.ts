// Seasonal trees shared by the garden objects and the neighbourhood canopy: deciduous trees lose their leaves in winter
// (trunk, branches and a faint twig haze instead of a crown), conifers stay green and carry snow on their tiers.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BARK = '#5b4632', TWIGS = '#7a6856', SNOW = '#f4f7f9';
const CROWN: Record<string, string> = { spring: '#6b9846', summer: '#4b7536', autumn: '#b57138', winter: '#4b7536' };
const CONIFER = '#2f5a3c', CONIFER_WINTER = '#3b5d48';
const AUTUMN = ['#c0612b', '#d89a32', '#a8452a', '#7f8a3c'];
// Spring: fresh light greens plus pink and white blossom (the last two drop petals); summer: deep, varied greens.
const SPRING = ['#8cbf5a', '#a3cc6b', '#79ad4c', '#f0bfd0', '#f4eee4'], BLOSSOM = 3;
const SUMMER = ['#3f6e30', '#4f7d37', '#5d8c3c', '#36622d'];
const PALETTE: Record<string, string[]> = { spring: SPRING, summer: SUMMER, autumn: AUTUMN };
/** Stable per-tree choice from its position (a tree keeps its colour as the view changes). */
const pick = (t: { x: number; y: number }, n: number) => ((Math.round(t.x * 3.1 + t.y * 5.7) % n) + n) % n;
/** A flat, ragged ring of fallen leaves, radius about 1, lying on the ground. */
let litter: THREE.BufferGeometry | null = null;
function litterGeometry() {
  if (litter) return litter;
  const shape = new THREE.Shape();
  for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 2, r = .75 + .25 * Math.sin(i * 2.7) * Math.cos(i * 1.3); i ? shape.lineTo(Math.cos(a) * r, Math.sin(a) * r) : shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  litter = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  return litter;
}

/** Trunk and branches of a bare tree, 1 m tall and about 1 m across, base at y = 0. Built once. */
let bare: THREE.BufferGeometry | null = null;
export function bareTreeGeometry() {
  if (bare) return bare;
  const parts: THREE.BufferGeometry[] = [];
  const limb = (from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number) => {
    const dir = to.clone().sub(from), len = dir.length(), g = new THREE.CylinderGeometry(r1, r0, len, 5, 1);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    g.translate(from.x, from.y, from.z);
    parts.push(g);
  };
  const top = new THREE.Vector3(0, .78, 0);
  limb(new THREE.Vector3(), top, .035, .018);
  // Five main limbs fanning out and up, each forking once: reads as a winter silhouette from any side.
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * Math.PI * 2 + .4, start = new THREE.Vector3(0, .42 + i * .07, 0);
    const mid = new THREE.Vector3(Math.cos(a) * .26, start.y + .24, Math.sin(a) * .26);
    limb(start, mid, .016, .01);
    limb(mid, new THREE.Vector3(Math.cos(a + .35) * .46, mid.y + .2, Math.sin(a + .35) * .46), .01, .004);
    limb(mid, new THREE.Vector3(Math.cos(a - .4) * .34, mid.y + .26, Math.sin(a - .4) * .34), .009, .004);
  }
  limb(top, new THREE.Vector3(.05, 1, -.03), .018, .005);
  bare = mergeGeometries(parts)!;
  return bare;
}

const mat = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: .95, ...extra });
const twigMat = () => mat(TWIGS, { transparent: true, opacity: .3, depthWrite: false });

/** One garden tree (height h, crown width w) for the season; an evergreen keeps its cone and gets a snow cap in winter. */
export function gardenTree(h: number, w: number, season: string, evergreen: boolean, foliage: string) {
  const g = new THREE.Group(), winter = season === 'winter';
  const add = (m: THREE.Mesh) => { m.castShadow = true; g.add(m); return m; };
  if (evergreen) {
    add(new THREE.Mesh(new THREE.CylinderGeometry(w * .04, w * .05, h * .25, 6), mat(BARK))).position.y = h * .125;
    add(new THREE.Mesh(new THREE.ConeGeometry(w * .5, h * .85, 10), mat(winter ? CONIFER_WINTER : foliage))).position.y = h * .575;
    if (winter) add(new THREE.Mesh(new THREE.ConeGeometry(w * .2, h * .32, 10), mat(SNOW))).position.y = h * .85;
    return g;
  }
  if (winter) {
    add(new THREE.Mesh(bareTreeGeometry(), mat(BARK))).scale.set(w, h, w);
    const haze = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), twigMat());
    haze.scale.set(w * .45, h * .28, w * .45); haze.position.y = h * .72; g.add(haze);
    return g;
  }
  add(new THREE.Mesh(new THREE.CylinderGeometry(w * .05, w * .06, h * .65, 6), mat('#766045'))).position.y = h * .325;
  const crown = add(new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat(foliage)));
  crown.scale.set(w * .5, h * .4, w * .5); crown.position.y = h * .65;
  const lobe = add(new THREE.Mesh(crown.geometry, crown.material)); lobe.scale.set(w * .32, h * .26, w * .32); lobe.position.set(w * .24, h * .56, w * .12);
  if (season === 'autumn') { const leaves = new THREE.Mesh(litterGeometry(), mat(foliage, { transparent: true, opacity: .55, depthWrite: false })); leaves.scale.set(w * .7, 1, w * .7); leaves.position.y = .03; g.add(leaves); }
  return g;
}

/** A shrub; in winter the leaves thin to grey-brown and the top carries snow. */
export function gardenShrub(h: number, w: number, d: number, season: string, foliage: string) {
  const g = new THREE.Group(), winter = season === 'winter';
  const bush = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat(winter ? '#8f8a78' : foliage));
  bush.scale.set(w * .5, h * .5, d * .5); bush.position.y = h * .5; bush.castShadow = true; g.add(bush);
  if (winter) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI * .32), mat(SNOW));
    cap.scale.set(w * .5, h * .52, d * .5); cap.position.y = h * .49; g.add(cap);
  }
  return g;
}

export type TreeSpot = { x: number; y: number; s: number };
/** Neighbourhood trees as instanced meshes. About a quarter are conifers (picked by position, so a tree keeps its kind
 *  across seasons); the rest are deciduous and bare in winter. Every part but snow takes the accent in the white model. */
export function canopyTrees(spots: TreeSpot[], season: string, accent: string) {
  const group = new THREE.Group(), winter = season === 'winter';
  const conifer = (t: TreeSpot) => (Math.round(t.x * 7 + t.y * 13) % 4 + 4) % 4 === 0;
  const leafy = spots.filter(t => !conifer(t)), firs = spots.filter(conifer);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, list: TreeSpot[], place: (t: TreeSpot) => [number, number, number, number], tint: string | null = accent) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((t, i) => { const [y, sx, sy, sz] = place(t); m.compose(v.set(t.x, y, t.y), q, s.set(sx, sy, sz)); mesh.setMatrixAt(i, m); });
    mesh.castShadow = true; mesh.userData.canopy = true; if (tint) mesh.userData.plainColour = tint; group.add(mesh);
  };
  const height = (t: TreeSpot) => 5.5 * t.s + 2;
  if (winter) {
    instanced(bareTreeGeometry(), mat(BARK), leafy, t => [0, 4.4 * t.s, height(t), 4.4 * t.s]);
    instanced(new THREE.IcosahedronGeometry(1, 1), twigMat(), leafy, t => [height(t) - 1.7 * t.s, 2 * t.s, 2.1 * t.s, 2 * t.s]);
  } else {
    // Autumn mixes rust, amber, red and a few late-green crowns (one instanced mesh per colour, so the white model's
    // accent still replaces them cleanly), and every tree drops a ring of leaves on the ground.
    // One instanced mesh per colour (the white model's accent then replaces them cleanly). Each crown gets a smaller second
    // lobe on a side picked by position, so the canopy reads as clumps of foliage rather than identical balls.
    const palette = PALETTE[season] ?? [CROWN[season] ?? CROWN.summer], k0 = season === 'autumn' ? .92 : 1;
    palette.forEach((colour, k) => {
      const group = leafy.filter(t => pick(t, palette.length) === k), material = mat(colour, { flatShading: true }), ball = new THREE.IcosahedronGeometry(1, 1);
      instanced(ball, material, group, t => [height(t) - 1.6 * t.s, 2.1 * t.s * k0, 2.4 * t.s, 2.1 * t.s * k0]);
      const lobes = group.map(t => { const a = (t.x * 1.7 + t.y * 2.3) % (Math.PI * 2); return { x: t.x + Math.cos(a) * 1.1 * t.s, y: t.y + Math.sin(a) * 1.1 * t.s, s: t.s, h: height(t) }; });
      instanced(ball, material, lobes, t => [(t as TreeSpot & { h: number }).h - 2.3 * t.s, 1.5 * t.s * k0, 1.6 * t.s, 1.5 * t.s * k0]);
      if (season === 'spring' && k >= BLOSSOM) instanced(litterGeometry(), mat(colour, { transparent: true, opacity: .6, depthWrite: false }), group, t => [.05, 2.8 * t.s, 1, 2.8 * t.s], null);
    });
    if (season === 'autumn') AUTUMN.forEach((colour, k) => instanced(litterGeometry(), mat(colour, { transparent: true, opacity: .75, depthWrite: false }), leafy.filter(t => pick(t, AUTUMN.length) === k), t => [.05, 3.2 * t.s, 1, 3.2 * t.s], null));
    instanced(new THREE.CylinderGeometry(.12, .18, 1, 6), mat(BARK, { roughness: 1 }), leafy, t => [(height(t) - 2 * t.s) / 2, 1, height(t) - 2 * t.s, 1]);
  }
  // Conifers: trunk plus two stacked cones; in winter a snow cone follows each tier's slope just proud of it.
  const cone = new THREE.ConeGeometry(1, 1, 8);
  instanced(new THREE.CylinderGeometry(.1, .15, 1, 6), mat(BARK), firs, t => [.6 * t.s, 1, 1.2 * t.s, 1]);
  instanced(cone, mat(winter ? CONIFER_WINTER : CONIFER, { flatShading: true }), firs, t => [height(t) * .42, 1.8 * t.s, height(t) * .62, 1.8 * t.s]);
  instanced(cone, mat(winter ? CONIFER_WINTER : CONIFER, { flatShading: true }), firs, t => [height(t) * .72, 1.25 * t.s, height(t) * .5, 1.25 * t.s]);
  if (winter) {
    instanced(cone, mat(SNOW, { flatShading: true }), firs, t => [height(t) * .565, 1 * t.s, height(t) * .33, 1 * t.s], null);
    instanced(cone, mat(SNOW, { flatShading: true }), firs, t => [height(t) * .85, .68 * t.s, height(t) * .26, .68 * t.s], null);
  }
  return group;
}
