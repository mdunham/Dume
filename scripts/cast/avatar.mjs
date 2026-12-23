// Reads one Microsoft Rocketbox avatar (MIT) and returns its surface as a triangle soup in metres, Y up, facing +Z.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

Object.assign(globalThis, { self: globalThis, window: globalThis, document: { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_v) {} }) } });

/** Five expressions, each folded down from the avatar's 175 blend shapes. */
const FACE = {
  jaw: { AK_25_JawOpen: 1 },
  blink: { AK_09_EyeBlinkLeft: 1, AK_10_EyeBlinkRight: 1 },
  angry: { AK_01_BrowDownLeft: 1, AK_02_BrowDownRight: 1, AK_50_NoseSneerLeft: 0.8, AK_51_NoseSneerRight: 0.8, AK_19_EyeSquintLeft: 0.5, AK_20_EyeSquintRight: 0.5, AK_30_MouthFrownLeft: 0.6, AK_31_MouthFrownRight: 0.6, AK_48_MouthUpperUpLeft: 0.35, AK_49_MouthUpperUpRight: 0.35 },
  pain: { AK_03_BrowInnerUp: 0.7, AK_19_EyeSquintLeft: 1, AK_20_EyeSquintRight: 1, AK_07_CheekSquintLeft: 1, AK_08_CheekSquintRight: 1, AK_46_MouthStretchLeft: 1, AK_47_MouthStretchRight: 1, AK_48_MouthUpperUpLeft: 0.7, AK_49_MouthUpperUpRight: 0.7, AK_34_MouthLowerDownLeft: 0.7, AK_35_MouthLowerDownRight: 0.7 },
  smile: { AK_44_MouthSmileLeft: 1, AK_45_MouthSmileRight: 1, AK_07_CheekSquintLeft: 0.5, AK_08_CheekSquintRight: 0.5 },
};
export const MORPHS = Object.keys(FACE);

export function loadAvatar(dir, name, facial = true) {
  const b = readFileSync(`${dir}/${name}/${name}${facial ? '_facial' : ''}.fbx`), warn = console.warn; console.warn = () => {};
  const root = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), ''); console.warn = warn;
  root.updateMatrixWorld(true);
  const joints = {}, v = new THREE.Vector3(); root.traverse((o) => { if (o.isBone && !joints[o.name]) joints[o.name] = o.getWorldPosition(v).multiplyScalar(0.01).toArray(); });
  const tris = [];
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, bones = o.skeleton.bones;
    const mats = bones.map((bn, i) => new THREE.Matrix4().multiplyMatrices(bn.matrixWorld, o.skeleton.boneInverses[i]).multiply(o.bindMatrix));
    const dict = o.morphTargetDictionary ?? {}, key = (n) => Object.keys(dict).find((k) => k.endsWith(n));
    const morph = MORPHS.map((m) => Object.entries(FACE[m]).map(([n, w]) => [g.morphAttributes.position?.[dict[key(n)]], w]).filter(([a]) => a));
    const names = [o.material].flat().map((m) => m.name), p = new THREE.Vector3(), t = new THREE.Vector3(), n3 = new THREE.Matrix3();
    const corner = (i) => {
      const w = [], pos = new THREE.Vector3(), nor = new THREE.Vector3(), del = MORPHS.map(() => new THREE.Vector3()); let sum = 0;
      for (let k = 0; k < 4; k++) sum += SW.getComponent(i, k);
      for (let k = 0; k < 4; k++) {
        const wt = SW.getComponent(i, k) / (sum || 1); if (wt <= 0) continue; const bi = SI.getComponent(i, k), M = mats[bi]; w.push([bones[bi].name, wt]);
        pos.addScaledVector(p.fromBufferAttribute(P, i).applyMatrix4(M), wt); n3.setFromMatrix4(M); nor.addScaledVector(t.fromBufferAttribute(N, i).applyMatrix3(n3), wt);
        morph.forEach((list, m) => { for (const [a, f] of list) del[m].addScaledVector(t.fromBufferAttribute(a, i).applyMatrix3(n3), wt * f); });
      }
      return { p: pos.multiplyScalar(0.01), n: nor.normalize(), u: [U.getX(i), 1 - U.getY(i)], w, m: del.map((d) => d.multiplyScalar(0.01)) };
    };
    for (const r of g.groups.length ? g.groups : [{ start: 0, count: P.count, materialIndex: 0 }]) for (let i = r.start; i < r.start + r.count; i += 3) tris.push({ mat: names[r.materialIndex].replace(/^[a-z]+\d+_/, ''), v: [corner(i), corner(i + 1), corner(i + 2)] });
  });
  return { joints, tris };
}
