// Visual estilizado: cel shading com sombras coloridas, luz de contorno e traço de nanquim.
import * as THREE from 'three';

export const INK = new THREE.Color('#3a2146');
export const shared = { time: { value: 0 } };

// Rampa de 3 tons (sombra / meio / luz) com bordas duras
function makeRamp() {
  const data = new Uint8Array([70, 70, 70, 255, 150, 150, 150, 255, 215, 215, 215, 255, 255, 255, 255, 255]);
  const t = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}
export const ramp = makeRamp();

const rimColor = new THREE.Color('#ffc59e');

// Material toon com luz de contorno (rim) pêssego
export function toon(color, { rim = 0.35, wind = 0, emissive, emissiveIntensity = 1, ...rest } = {}) {
  const m = new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...rest });
  if (emissive) {
    m.emissive = new THREE.Color(emissive);
    m.emissiveIntensity = emissiveIntensity;
  }
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRim = { value: rim };
    sh.uniforms.uRimColor = { value: rimColor };
    sh.uniforms.uTime = shared.time;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRim; uniform vec3 uRimColor;')
      .replace(
        '#include <opaque_fragment>',
        `float rimF = pow(1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
         outgoingLight += uRimColor * smoothstep(0.35, 0.6, rimF) * uRim;
         #include <opaque_fragment>`
      );
    if (wind > 0) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec3 wp = vec3(0.0);
           #ifdef USE_INSTANCING
             wp = instanceMatrix[3].xyz;
           #endif
           float sway = sin(uTime * 1.8 + wp.x * 0.45 + wp.z * 0.3) * ${wind.toFixed(3)};
           transformed.x += sway * position.y;
           transformed.z += sway * 0.6 * position.y;`
        );
    }
  };
  m.customProgramCacheKey = () => `toon-${rim}-${wind}`;
  return m;
}

// Traço de contorno (casco invertido): cópia levemente maior, só faces de trás.
const inkMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
export function outline(mesh, thickness = 0.045) {
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  const r = g.boundingSphere.radius || 1;
  const o = new THREE.Mesh(g, inkMat);
  o.position.copy(g.boundingSphere.center).multiplyScalar(-thickness / r);
  o.scale.setScalar(1 + thickness / r);
  o.castShadow = false;
  o.receiveShadow = false;
  o.raycast = () => {};
  mesh.add(o);
  return o;
}

// Adiciona contorno em todos os meshes de um grupo
export function outlineAll(group, thickness = 0.045) {
  const list = [];
  group.traverse((o) => {
    if (o.isMesh && !o.userData.noInk && o.material !== inkMat) list.push(o);
  });
  return list.map((m) => outline(m, thickness));
}

export function flat(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  return g;
}
