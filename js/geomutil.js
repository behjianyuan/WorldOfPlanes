import * as THREE from 'three';
/** Concatenates geometries (position, normal, uv, optional color) into one non-indexed geometry. */
export function mergeGeometries(list) {
  const L = list.map(g => (g.index ? g.toNonIndexed() : g)); let n = 0; for (const g of L) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), hasC = L.some(g => g.attributes.color), C = hasC ? new Float32Array(n * 3).fill(1) : null; let o = 0;
  for (const g of L) { const c = g.attributes.position.count; P.set(g.attributes.position.array.subarray(0, c * 3), o * 3); if (!g.attributes.normal) g.computeVertexNormals(); N.set(g.attributes.normal.array.subarray(0, c * 3), o * 3); if (g.attributes.uv) U.set(g.attributes.uv.array.subarray(0, c * 2), o * 2); if (hasC && g.attributes.color) C.set(g.attributes.color.array.subarray(0, c * 3), o * 3); o += c; }
  const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.BufferAttribute(P, 3)); r.setAttribute('normal', new THREE.BufferAttribute(N, 3)); r.setAttribute('uv', new THREE.BufferAttribute(U, 2)); if (hasC) r.setAttribute('color', new THREE.BufferAttribute(C, 3)); return r;
}
const _c = new THREE.Color();
/** Paints a geometry with one vertex colour. */
export function tint(g, color) { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n * 3); _c.set(color); for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; }
