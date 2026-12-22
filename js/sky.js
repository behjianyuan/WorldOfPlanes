import * as THREE from 'three';
// exponential haze instead of exp2, so distant mountains fade naturally
THREE.ShaderChunk.fog_fragment = THREE.ShaderChunk.fog_fragment.replace(/float fogFactor = 1\.0 - exp\( - fogDensity \* fogDensity \* vFogDepth \* vFogDepth \);/, 'float fogFactor = 1.0 - exp( - fogDensity * vFogDepth );');
const c = h => new THREE.Color(h);
export const TIMES = {
  day: { label: 'Day', el: 52, az: 120, sun: '#fff4e2', si: 3.0, amb: '#bcd6f2', gnd: '#6b7358', ai: 1.5, zen: '#1f5fb4', hor: '#b9d3ea', deep: '#0b3a55', cloud: '#ffffff', shade: '#a9b8c9', lights: .25, exp: .92 },
  morning: { label: 'Morning', el: 17, az: 88, sun: '#ffdcb0', si: 2.7, amb: '#a9c1dd', gnd: '#6d6a55', ai: 1.15, zen: '#2c62ab', hor: '#e2d3c0', deep: '#12384c', cloud: '#fff3e4', shade: '#97a3b8', lights: .5, exp: .95 },
  sunset: { label: 'Sunset', el: 5, az: 282, sun: '#ff9a55', si: 2.3, amb: '#8c93b8', gnd: '#5a4a48', ai: .95, zen: '#263a78', hor: '#f0a06a', deep: '#1c2f45', cloud: '#ffc59b', shade: '#6d6484', lights: .85, exp: 1.0 },
  night: { label: 'Night', el: 38, az: 200, sun: '#9db4dd', si: .6, amb: '#2b3a5c', gnd: '#10131a', ai: 1.0, zen: '#040814', hor: '#141f36', deep: '#050c16', cloud: '#3b4763', shade: '#161c2c', lights: 1, exp: 1.9, night: 1 },
};
export class Sky {
  constructor(scene, key, mobile) {
    const t = (this.t = TIMES[key]); const e = t.el * Math.PI / 180, a = t.az * Math.PI / 180; this.dir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
    this.sun = new THREE.DirectionalLight(t.sun, t.si); this.sun.castShadow = true; const S = this.sun.shadow; S.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048); S.camera.near = 10; S.camera.far = 900; S.bias = -.0006; S.normalBias = .06; const r = 75; Object.assign(S.camera, { left: -r, right: r, top: r, bottom: -r }); scene.add(this.sun, this.sun.target); this.hemi = new THREE.HemisphereLight(t.amb, t.gnd, t.ai); scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(t.hor, 3e-5); this.scene = scene;
    this.u = { zen: { value: c(t.zen) }, hor: { value: c(t.hor) }, sun: { value: this.dir }, sc: { value: c(t.sun) }, night: { value: t.night || 0 }, alt: { value: 0 } };
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: this.u, vertexShader: 'varying vec3 d; void main(){d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec3 d; uniform vec3 zen,hor,sun,sc; uniform float night,alt; float h(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
void main(){ vec3 n=normalize(d); float y=n.y+alt*.035; vec3 z=mix(zen,zen*.42,alt); vec3 c=mix(hor,z,pow(clamp(y,0.,1.),.52)); float s=max(dot(n,sun),0.); c+=sc*(pow(s,900.)*(night>.5?1.2:9.)+pow(s,9.)*.16*(1.-night*.6)); if(night>.5&&n.y>0.){vec3 q=floor(n*230.);float r=h(q);c+=vec3(step(.9975,r))*smoothstep(0.,.3,n.y)*(.35+.65*h(q+3.));} gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` })); this.dome.renderOrder = -10; this.dome.frustumCulled = false; scene.add(this.dome);
    this.clouds(scene, t, mobile);
  }
  clouds(scene, t, mobile) { const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d'); let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 90; i++) { const a = R() * 6.28, d = Math.pow(R(), .7) * 78, x = 128 + Math.cos(a) * d * 1.2, y = 138 + Math.sin(a) * d * .62, r = 18 + R() * 34, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, 'rgba(255,255,255,.2)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 256, 256); }
    const T = new THREE.CanvasTexture(cv), N = (this.N = mobile ? 150 : 380); const geo = new THREE.InstancedBufferGeometry(), base = new THREE.PlaneGeometry(1, 1); geo.index = base.index; geo.setAttribute('position', base.attributes.position); geo.setAttribute('uv', base.attributes.uv); this.ca = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4); this.ca.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('ci', this.ca); geo.instanceCount = N;
    this.cm = new THREE.Mesh(geo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { map: { value: T }, a: { value: c(t.cloud) }, b: { value: c(t.shade) }, f: { value: c(t.hor) } }, vertexShader: `attribute vec4 ci; varying vec2 u; varying float k; varying float q;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){ u=uv; vec4 m=viewMatrix*vec4(ci.xyz,1.); float D=-m.z; k=smoothstep(250.,1500.,D)*(1.-smoothstep(30000.,46000.,length(ci.xz-cameraPosition.xz))); q=1.-exp(-D*2.2e-5); m.xy+=position.xy*vec2(ci.w*1.7,ci.w); gl_Position=projectionMatrix*m;
#include <logdepthbuf_vertex>
}`, fragmentShader: `uniform sampler2D map; uniform vec3 a,b,f; varying vec2 u; varying float k; varying float q;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
#include <logdepthbuf_fragment>
 float t=texture2D(map,u).a; vec3 c=mix(b,a,smoothstep(.25,.75,u.y)); gl_FragColor=vec4(mix(c,f,q),t*k*.92);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}` })); this.cm.frustumCulled = false; this.cm.renderOrder = 5; scene.add(this.cm);
    this.cells = 40000; }
  update(cam, origin, focus) { // cam/focus absolute
    const o = cam.clone().sub(origin); this.dome.position.copy(o); const H = 1900, h = Math.max(cam.y, 1); this.scene.fog.density = 2.6e-5 * (H / h) * (1 - Math.exp(-h / H)) + 1.6e-6; this.u.alt.value = Math.min(1, h / 13000);
    const f = focus.clone().sub(origin); this.sun.target.position.copy(f); this.sun.position.copy(f).addScaledVector(this.dir, 450);
    // cumulus fields: a repeating field of hashed clusters around the camera
    const A = this.ca.array, C = 9000, n = 10, ci = Math.floor(cam.x / C), cj = Math.floor(cam.z / C), L = []; const hs = (a, b, s) => { const v = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
    for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) { const a = ci + i, b = cj + j; if (hs(a, b, 1) > .5) continue; const x = (a + hs(a, b, 2)) * C, z = (b + hs(a, b, 3)) * C, y = 1250 + hs(a, b, 4) * 900, s = 500 + hs(a, b, 5) * 1100; for (let q = 0; q < 6; q++) { const X = x + (hs(a, b, q + 10) - .5) * s * 3.4, Z = z + (hs(a, b, q + 20) - .5) * s * 3.4; L.push([X - origin.x, y + (hs(a, b, q + 30) - .3) * s * .45, Z - origin.z, s * (.7 + hs(a, b, q + 40) * .7), (X - cam.x) ** 2 + (Z - cam.z) ** 2]); } }
    L.sort((a, b) => a[4] - b[4]); const m = Math.min(this.N, L.length); for (let i = 0; i < m; i++) { const q = L[m - 1 - i]; A[i * 4] = q[0]; A[i * 4 + 1] = q[1]; A[i * 4 + 2] = q[2]; A[i * 4 + 3] = q[3]; } this.cm.geometry.instanceCount = m; this.ca.needsUpdate = true;
  }
}
