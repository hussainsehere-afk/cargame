import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const CELL = 60;
const ROAD_W = 14;
const BLOCK_SIZE = 46;
const CHUNK_RADIUS = 2; // 5x5 chunks = 300m x 300m around player

function hash2D(gx, gz) {
  let h = (gx * 374761393 + gz * 668265263) ^ 0x5bf03635;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function makeRng(seed) {
  let s = (seed % 2147483646) + 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function cvs(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, isColor = true, anisotropy = 8) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  if (isColor) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createAsphaltCanvas(rn) {
  const [c, x] = cvs(1024, 1024);
  x.fillStyle = '#2d2f33';
  x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 65000; i++) {
    const v = (24 + rn() * 62) | 0;
    x.fillStyle = `rgba(${v},${v},${v + 4},${0.25 + rn() * 0.45})`;
    x.fillRect(rn() * 1024, rn() * 1024, 1 + rn() * 2, 1 + rn() * 2);
  }
  x.strokeStyle = 'rgba(14,14,17,.55)';
  for (let i = 0; i < 16; i++) {
    x.lineWidth = 1 + rn() * 1.4;
    x.beginPath();
    let a = rn() * 1024;
    let b = rn() * 1024;
    x.moveTo(a, b);
    for (let k = 0; k < 10; k++) {
      a += rn() * 60 - 30;
      b += rn() * 60 - 30;
      x.lineTo(a, b);
    }
    x.stroke();
  }
  for (let i = 0; i < 10; i++) {
    x.fillStyle = 'rgba(10,10,12,.11)';
    x.beginPath();
    x.ellipse(rn() * 1024, rn() * 1024, 28 + rn() * 55, 14 + rn() * 28, rn() * 3, 0, 7);
    x.fill();
  }
  return c;
}

function createConcreteCanvas(rn) {
  const [c, x] = cvs(256, 256);
  x.fillStyle = '#a5a39d';
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8000; i++) {
    const v = (120 + rn() * 70) | 0;
    x.fillStyle = `rgba(${v},${v},${v - 4},.5)`;
    x.fillRect(rn() * 256, rn() * 256, 2, 2);
  }
  x.strokeStyle = 'rgba(60,60,58,.6)';
  x.lineWidth = 2;
  for (let i = 0; i <= 256; i += 64) {
    x.beginPath();
    x.moveTo(i, 0);
    x.lineTo(i, 256);
    x.stroke();
    x.beginPath();
    x.moveTo(0, i);
    x.lineTo(256, i);
    x.stroke();
  }
  return c;
}

function createBuildingTextures(type, rn) {
  const [c, x] = cvs(256, 256);
  const [e, y] = cvs(256, 256);
  y.fillStyle = '#000';
  y.fillRect(0, 0, 256, 256);

  const lit = (X, Y, W, H) => {
    if (rn() < 0.38) {
      y.fillStyle = rn() < 0.65 ? '#ffcf86' : '#c4dcff';
      y.fillRect(X, Y, W, H);
    }
  };
  const nz = (b, n, a) => {
    x.fillStyle = b;
    x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < n; i++) {
      const v = (rn() * 60) | 0;
      x.fillStyle = `rgba(${v + 90},${v + 88},${v + 82},${a})`;
      x.fillRect(rn() * 256, rn() * 256, 2, 2);
    }
  };
  const gl = (X, Y, W, H) => {
    const b = (30 + rn() * 30) | 0;
    const g = x.createLinearGradient(0, Y, 0, Y + H);
    g.addColorStop(0, `rgb(${b + 35},${b + 55},${b + 80})`);
    g.addColorStop(1, `rgb(${b},${b + 12},${b + 26})`);
    x.fillStyle = g;
    x.fillRect(X, Y, W, H);
  };

  if (type === 0) {
    const g = x.createLinearGradient(0, 0, 256, 256);
    g.addColorStop(0, '#4f87a3');
    g.addColorStop(0.5, '#3a6a85');
    g.addColorStop(1, '#5b9bb8');
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        const s = (rn() * 40) | 0;
        x.fillStyle = `rgba(${130 + s},${180 + s},${210 + s},${0.05 + rn() * 0.16})`;
        x.fillRect(j * 32 + 2, i * 32 + 2, 28, 28);
        lit(j * 32 + 3, i * 32 + 3, 26, 26);
      }
    }
    x.fillStyle = '#7d8b95';
    for (let k = 0; k <= 256; k += 32) {
      x.fillRect(k - 1, 0, 2, 256);
      x.fillRect(0, k - 1, 256, 2);
    }
    x.fillStyle = '#3e4851';
    for (let k = 0; k < 256; k += 64) x.fillRect(0, k + 28, 256, 8);
  } else if (type === 1) {
    x.fillStyle = '#b8aa9c';
    x.fillRect(0, 0, 256, 256);
    for (let r = 0; r < 32; r++) {
      for (let k = -1; k < 19; k++) {
        const v = (rn() * 30) | 0;
        x.fillStyle = `rgb(${128 + v},${64 + v / 2},${50 + v / 2})`;
        x.fillRect(k * 14 + (r % 2 ? 7 : 0) + 1, r * 8 + 1, 12, 6);
      }
    }
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const X = j * 128 + 34;
        const Y = i * 128 + 22;
        x.fillStyle = '#ece7df';
        x.fillRect(X - 5, Y - 5, 70, 94);
        gl(X, Y, 60, 84);
        x.fillStyle = '#ece7df';
        x.fillRect(X + 29, Y, 2, 84);
        x.fillRect(X - 8, Y + 84, 76, 6);
        lit(X, Y, 60, 84);
      }
    }
  } else if (type === 2) {
    nz('#a8a7a1', 5000, 0.3);
    for (let f = 0; f < 4; f++) {
      const Y = f * 64 + 14;
      gl(0, Y, 256, 38);
      for (let k = 0; k < 8; k++) lit(k * 32 + 2, Y + 2, 28, 34);
      x.fillStyle = '#8e8d88';
      for (let k = 0; k <= 256; k += 32) x.fillRect(k - 1, Y, 3, 38);
      x.fillStyle = '#6f6e6a';
      x.fillRect(0, f * 64 + 56, 256, 4);
    }
  } else {
    nz('#cdbd9e', 5500, 0.28);
    x.fillStyle = 'rgba(90,75,50,.25)';
    for (let k = 0; k < 256; k += 16) x.fillRect(0, k, 256, 1);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        const X = j * 64 + 20;
        const Y = i * 64 + 12;
        x.fillStyle = '#a39272';
        x.fillRect(X - 4, Y - 6, 32, 6);
        gl(X, Y, 24, 44);
        x.fillStyle = '#e8dcc4';
        x.fillRect(X + 11, Y, 2, 44);
        x.fillRect(X - 4, Y + 44, 32, 4);
        lit(X, Y, 24, 44);
      }
    }
  }
  return [tex(c), tex(e)];
}

export function createInfiniteCity(scene, world, groundMaterial, maxAnisotropy = 8) {
  const initRn = makeRng(11);
  const aniso = Math.min(maxAnisotropy || 4, 8);
  const mkTex = (c, isColor = true) => tex(c, isColor, aniso);

  const aC = createAsphaltCanvas(initRn);
  const aT = mkTex(aC);
  const aB = mkTex(aC, false);
  aT.repeat.set(CELL / 7, 2);
  aB.repeat.copy(aT.repeat);
  const roadM = new THREE.MeshStandardMaterial({
    map: aT,
    bumpMap: aB,
    bumpScale: 1.2,
    roughness: 0.88,
    metalness: 0
  });

  const cC = createConcreteCanvas(initRn);
  const cT = mkTex(cC);
  cT.repeat.set(BLOCK_SIZE / 8, BLOCK_SIZE / 8);
  const slabM = new THREE.MeshStandardMaterial({ map: cT, roughness: 0.9 });

  const gT = mkTex(cC);
  gT.repeat.set(60, 60);
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: gT, color: 0x4c5a45, roughness: 0.95 })
  );
  groundMesh.position.y = -0.05;
  groundMesh.receiveShadow = true;
  scene.add(groundMesh);

  // Road wear overlay
  const [wearC, wearX] = cvs(512, 128);
  for (const t of [-5.2, -1.9, 1.9, 5.2]) {
    for (const o of [-0.62, 0.62]) {
      const y0 = ((t + 7) * 128) / 14 + o * 9.14;
      const gg = wearX.createLinearGradient(0, y0 - 8, 0, y0 + 8);
      gg.addColorStop(0, 'rgba(0,0,0,0)');
      gg.addColorStop(0.5, 'rgba(0,0,0,.28)');
      gg.addColorStop(1, 'rgba(0,0,0,0)');
      wearX.fillStyle = gg;
      wearX.fillRect(0, y0 - 8, 512, 16);
    }
  }
  for (let i = 0; i < 16; i++) {
    wearX.fillStyle = `rgba(0,0,0,${0.1 + initRn() * 0.16})`;
    wearX.beginPath();
    wearX.ellipse(initRn() * 512, initRn() * 128, 10 + initRn() * 30, 3 + initRn() * 6, 0, 0, 7);
    wearX.fill();
  }
  const wearTex = tex(wearC);
  wearTex.repeat.set(CELL / 32, 1);
  const wearM = new THREE.MeshStandardMaterial({
    map: wearTex,
    transparent: true,
    depthWrite: false,
    roughness: 1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });

  // Building materials
  const SZ = [
    [16, 14.4],
    [8, 8],
    [16, 14.4],
    [12.8, 14.4]
  ];
  const TX = [0, 1, 2, 3].map((t) => createBuildingTextures(t, initRn));
  const mkMat = (t, col, ro, me) => {
    const m = new THREE.MeshStandardMaterial({
      map: TX[t][0],
      emissiveMap: TX[t][1],
      emissive: 0xffffff,
      emissiveIntensity: 0,
      color: col,
      roughness: ro,
      metalness: me
    });
    m.userData.sz = SZ[t];
    return m;
  };
  const GL = [0xffffff, 0xbfd8ee, 0xd6e8da].map((c) => mkMat(0, c, 0.14, 0.4));
  const BR = [0xffffff, 0xd4b09a, 0xeadccf].map((c) => mkMat(1, c, 0.85, 0));
  const OF = [0xffffff, 0xd0d8e2, 0xe6dccb].map((c) => mkMat(2, c, 0.7, 0.05));
  const ST = [0xffffff, 0xe3d6c0].map((c) => mkMat(3, c, 0.8, 0));

  const roofM = new THREE.MeshStandardMaterial({ color: 0x6d6f72, roughness: 0.8 });
  const tankM = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.9 });
  const cornM = new THREE.MeshStandardMaterial({ color: 0xb9ad9d, roughness: 0.85 });
  const redM = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  const storeG = new THREE.MeshPhysicalMaterial({ color: 0x15191d, metalness: 0.8, roughness: 0.08 });
  const awnM = [0xb02a2a, 0x2a5ab0, 0x2a8a4a, 0xc9902a].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 })
  );
  const whiteLineM = new THREE.MeshStandardMaterial({
    color: 0xe8e8e4,
    roughness: 0.6,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4
  });
  const yellowLineM = new THREE.MeshStandardMaterial({
    color: 0xe6b422,
    roughness: 0.6,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4
  });
  const steelM = new THREE.MeshStandardMaterial({ color: 0x2a2d31, metalness: 0.7, roughness: 0.4 });
  const bulbM = new THREE.MeshBasicMaterial({ color: 0x887766 });
  const manholeM = new THREE.MeshStandardMaterial({ color: 0x2a2a2c, metalness: 0.8, roughness: 0.5 });
  const hydrantM = new THREE.MeshStandardMaterial({ color: 0xb01818, roughness: 0.5, metalness: 0.3 });
  const trunkM = new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 1 });
  const leafM = new THREE.MeshStandardMaterial({ color: 0x3d6b2f, roughness: 0.9 });
  const theadM = new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.6 });

  const LM = [0, 1].map(() => [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: 0x111111 })));
  const LIGHT_COL = [
    [2.4, 0.15, 0.1],
    [2.4, 1.6, 0.2],
    [0.15, 2.4, 0.65]
  ];

  // Shared geometries
  const roadGeo = new THREE.PlaneGeometry(CELL, ROAD_W).rotateX(-Math.PI / 2);
  const slabGeo = new THREE.BoxGeometry(BLOCK_SIZE, 0.16, BLOCK_SIZE);
  const unitPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.26, 3.6, 8);
  const leafGeo = new THREE.IcosahedronGeometry(1, 1);
  {
    const lp = leafGeo.attributes.position;
    for (let i = 0; i < lp.count; i++) {
      const n = 1 + 0.16 * Math.sin(lp.getX(i) * 5 + lp.getY(i) * 3) * Math.cos(lp.getZ(i) * 4);
      lp.setXYZ(i, lp.getX(i) * n, lp.getY(i) * n, lp.getZ(i) * n);
    }
    leafGeo.computeVertexNormals();
  }
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 9, 8);
  const armGeo = new THREE.BoxGeometry(1, 0.1, 0.1);
  const bulbGeo = new THREE.BoxGeometry(0.7, 0.12, 0.3);
  const manholeGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.03, 14);
  const hydrantGeo = new THREE.CylinderGeometry(0.13, 0.16, 0.7, 8);
  const tpoleGeo = new THREE.CylinderGeometry(0.09, 0.12, 5.6, 8);
  const theadGeo = new THREE.BoxGeometry(0.5, 1.4, 0.5);
  const tlightGeo = new THREE.SphereGeometry(0.15, 8, 6);
  const tankCylGeo = new THREE.CylinderGeometry(1.3, 1.3, 2.4, 10);
  const tankConeGeo = new THREE.ConeGeometry(1.45, 1, 10);
  const spireGeo = new THREE.CylinderGeometry(0.07, 0.12, 9, 6);
  const spireDotGeo = new THREE.SphereGeometry(0.3, 8, 6);

  const dummy = new THREE.Object3D();
  const mt = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };

  function buildChunk(gx, gz) {
    const rn = makeRng(hash2D(gx, gz));
    const pick = (a) => a[(rn() * a.length) | 0];
    const group = new THREE.Group();
    const disposables = [];
    const body = new CANNON.Body({ mass: 0, material: groundMaterial, collisionFilterGroup: 1 });

    const rx = gx * CELL;
    const rz = gz * CELL;
    const bx = rx + 30;
    const bz = rz + 30;

    // 1. Road segments (horizontal along z=rz, vertical along x=rx)
    const rH = new THREE.Mesh(roadGeo, roadM);
    rH.position.set(rx, 0.02, rz);
    group.add(rH);

    const rV = new THREE.Mesh(roadGeo, roadM);
    rV.rotation.y = Math.PI / 2;
    rV.position.set(rx, 0.021, rz);
    group.add(rV);

    const wH = new THREE.Mesh(roadGeo, wearM);
    wH.position.set(rx, 0.03, rz);
    group.add(wH);

    const wV = new THREE.Mesh(roadGeo, wearM);
    wV.rotation.y = Math.PI / 2;
    wV.position.set(rx, 0.031, rz);
    group.add(wV);

    // 2. Lane markings
    const wl = [];
    const yl = [];
    const mk = (l, ax, s, t, ls, wt) =>
      l.push(ax ? mt(rx + t, 0.04, rz + s, wt, 1, ls) : mt(rx + s, 0.04, rz + t, ls, 1, wt));

    for (const ax of [0, 1]) {
      for (const [a, b] of [
        [-30, -7],
        [7, 30]
      ]) {
        const m = (a + b) / 2;
        const l = b - a;
        mk(yl, ax, m, -0.22, l, 0.13);
        mk(yl, ax, m, 0.22, l, 0.13);
        mk(wl, ax, m, -6.5, l, 0.16);
        mk(wl, ax, m, 6.5, l, 0.16);
      }
      for (let s = -26; s <= 26; s += 8) {
        if (Math.abs(s) < 13) continue;
        mk(wl, ax, s, -3.5, 3, 0.13);
        mk(wl, ax, s, 3.5, 3, 0.13);
      }
      // Crosswalks & stop lines at (rx, rz)
      for (const sd2 of [-1, 1]) {
        for (let t = -5.6; t <= 5.7; t += 1.2) {
          mk(wl, ax, sd2 * 9, t, 3, 0.6);
        }
        mk(wl, ax, -sd2 * 11.3, sd2 * (ax ? -3.5 : 3.5), 0.5, 7);
      }
    }

    const addInst = (geo, mat, mats) => {
      if (!mats.length) return;
      const im = new THREE.InstancedMesh(geo, mat, mats.length);
      mats.forEach((m, i) => im.setMatrixAt(i, m));
      group.add(im);
    };
    addInst(unitPlane, whiteLineM, wl);
    addInst(unitPlane, yellowLineM, yl);

    // 3. Sidewalk slab
    const slab = new THREE.Mesh(slabGeo, slabM);
    slab.position.set(bx, 0.08, bz);
    group.add(slab);

    // 4. Buildings in block (bx, bz)
    const bld = (x, z, w, d, h, m, y0 = 0.16, addCol = false) => {
      const g = new THREE.BoxGeometry(w, h, d);
      disposables.push(g);
      const uv = g.attributes.uv;
      const [tw, th] = m.userData.sz;
      const sc = [d, d, 0, 0, w, w];
      for (let f = 0; f < 6; f++) {
        for (let k = 0; k < 4; k++) {
          const idx = f * 4 + k;
          if (f === 2 || f === 3) uv.setXY(idx, 0.02, 0.02);
          else uv.setXY(idx, (uv.getX(idx) * sc[f]) / tw, (uv.getY(idx) * h) / th);
        }
      }
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y0 + h / 2, z);
      group.add(mesh);
      if (addCol) {
        body.addShape(
          new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)),
          new CANNON.Vec3(x, y0 + h / 2, z)
        );
      }
    };

    const part = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      if (sx !== 1 || sy !== 1 || sz !== 1) mesh.scale.set(sx, sy, sz);
      group.add(mesh);
    };

    const addRoof = (x, z, w, d, top, tall) => {
      const n = 1 + ((rn() * 3) | 0);
      for (let i = 0; i < n; i++) {
        const a = 1.5 + rn() * 3;
        const hh = 1.2 + rn() * 1.4;
        part(
          unitBox,
          roofM,
          x + (rn() - 0.5) * w * 0.55,
          top + hh / 2,
          z + (rn() - 0.5) * d * 0.55,
          a,
          hh,
          a * (0.6 + rn() * 0.8)
        );
      }
      if (rn() < 0.4) {
        const tx = x + (rn() - 0.5) * w * 0.4;
        const tz = z + (rn() - 0.5) * d * 0.4;
        part(tankCylGeo, tankM, tx, top + 2.2, tz);
        part(tankConeGeo, tankM, tx, top + 3.9, tz);
        part(unitBox, roofM, tx, top + 0.5, tz, 2, 1, 2);
      }
      if (tall) {
        part(spireGeo, roofM, x, top + 4.5, z);
        part(spireDotGeo, redM, x, top + 9.1, z);
      }
    };

    const districtWave = 45 + 32 * Math.sin(gx * 0.55) * Math.cos(gz * 0.55);
    const base = Math.max(12, districtWave);

    for (const i of [-1, 1]) {
      for (const j of [-1, 1]) {
        if (rn() < 0.07) continue;
        let px = bx + i * 9.5 + (rn() - 0.5) * 0.8;
        let pz = bz + j * 9.5 + (rn() - 0.5) * 0.8;
        const r = rn();
        const kind =
          base > 40
            ? r < 0.55
              ? 0
              : r < 0.8
                ? 1
                : 2
            : base > 22
              ? r < 0.3
                ? 0
                : r < 0.55
                  ? 1
                  : r < 0.8
                    ? 2
                    : 3
              : r < 0.4
                ? 3
                : r < 0.6
                  ? 4
                  : r < 0.85
                    ? 1
                    : 2;
        const w = 12 + rn() * 4;
        const d = 11 + rn() * 5;

        if (kind === 0) {
          const h = base * (0.7 + rn()) + 20;
          const pod = 6 + rn() * 3;
          const m = pick(GL);
          bld(px, pz, w + 0.8, d + 0.8, pod, pick(OF), 0.16, true);
          let ww = w;
          let dd = d;
          let y = 0.16 + pod;
          let hh = h * 0.6;
          bld(px, pz, ww, dd, hh, m, y, true);
          y += hh;
          ww *= 0.78;
          dd *= 0.78;
          hh = h * 0.3;
          bld(px, pz, ww, dd, hh, m, y, false);
          y += hh;
          if (rn() < 0.6) {
            ww *= 0.6;
            dd *= 0.6;
            hh = h * 0.15;
            bld(px, pz, ww, dd, hh, m, y, false);
            y += hh;
          }
          addRoof(px, pz, ww, dd, y, true);
        } else if (kind === 1) {
          const h = base * (0.35 + rn() * 0.7) + 8;
          const m = pick(OF);
          bld(px, pz, w, d, h, m, 0.16, true);
          let y = 0.16 + h;
          if (h > 25 && rn() < 0.5) {
            const hh = h * 0.25;
            bld(px, pz, w * 0.7, d * 0.7, hh, m, y, false);
            y += hh;
          }
          addRoof(px, pz, w, d, y, h > 30);
        } else if (kind === 2) {
          const h = base * (0.3 + rn() * 0.5) + 14;
          bld(px, pz, w, d, h, pick(ST), 0.16, true);
          part(unitBox, cornM, px, 0.16 + h + 0.35, pz, w + 0.8, 0.7, d + 0.8);
          addRoof(px, pz, w, d, 0.16 + h + 0.7, false);
        } else if (kind === 3) {
          const h = 10 + rn() * 18;
          bld(px, pz, w, d, h, pick(BR), 0.16, true);
          part(unitBox, cornM, px, 0.16 + h + 0.25, pz, w + 0.6, 0.5, d + 0.6);
          addRoof(px, pz, w, d, 0.16 + h + 0.5, false);
        } else {
          const h = 5 + rn() * 4;
          const w2 = w + 1.5;
          bld(px, pz, w2, d, h, pick(BR), 0.16, true);
          part(unitBox, pick(awnM), px, 3.6, pz + d / 2 + 0.8, w2 * 0.9, 0.2, 1.6);
          part(unitBox, storeG, px, 1.7, pz + d / 2 + 0.03, w2 * 0.9, 2.6, 0.1);
          addRoof(px, pz, w2, d, 0.16 + h, false);
        }
      }
    }

    // 5. Trees around sidewalk
    const trunks = [];
    const leaves = [];
    for (let e = -18; e <= 18; e += 12) {
      for (const [x, z] of [
        [e, -21],
        [e, 21],
        [-21, e],
        [21, e]
      ]) {
        if (rn() < 0.25) continue;
        const s = 2 + rn() * 1.2;
        trunks.push(mt(bx + x, 2, bz + z, 1, 1, 1));
        leaves.push(mt(bx + x, 3.4 + s * 0.9, bz + z, s, s * (0.9 + rn() * 0.4), s, rn() * 6));
      }
    }
    addInst(trunkGeo, trunkM, trunks);
    addInst(leafGeo, leafM, leaves);

    // 6. Street lamps
    const poles = [];
    const arms = [];
    const bulbs = [];
    for (const ax of [0, 1]) {
      for (const s of [-15, 15]) {
        for (const sd2 of [-1, 1]) {
          const o = sd2 * 8.5;
          const ty = -sd2 * 1.6;
          const px = ax ? rx + o : rx + s;
          const pz = ax ? rz + s : rz + o;
          poles.push(mt(px, 4.7, pz));
          arms.push(
            ax ? mt(px + ty / 2, 9.1, pz, 1.6, 1, 1) : mt(px, 9.1, pz + ty / 2, 1, 1, 1.6, Math.PI / 2)
          );
          const lbx = ax ? px + ty : px;
          const lbz = ax ? pz : pz + ty;
          bulbs.push(mt(lbx, 8.95, lbz));
        }
      }
    }
    addInst(poleGeo, steelM, poles);
    addInst(armGeo, steelM, arms);
    addInst(bulbGeo, bulbM, bulbs);

    // 7. Manholes & fire hydrants
    const mhs = [];
    for (let i = 0; i < 3; i++) {
      const ax = i % 2;
      const s = -28 + rn() * 56;
      if (Math.abs(s) < 12) continue;
      const t = (rn() < 0.5 ? -1 : 1) * (rn() < 0.5 ? 1.9 : 5.2);
      mhs.push(ax ? mt(rx + t, 0.045, rz + s) : mt(rx + s, 0.045, rz + t));
    }
    addInst(manholeGeo, manholeM, mhs);

    const hys = [];
    for (let k = 0; k < 2; k++) {
      hys.push(mt(bx + (rn() < 0.5 ? -1 : 1) * 21.2, 0.51, bz + (rn() - 0.5) * 30));
    }
    addInst(hydrantGeo, hydrantM, hys);

    // 8. Traffic lights at intersection (rx, rz)
    const tpoles = [];
    const theads = [];
    const tlights = [
      [[], [], []],
      [[], [], []]
    ];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = rx + sx * 8.2;
        const pz = rz + sz * 8.2;
        tpoles.push(mt(px, 3, pz));
        theads.push(mt(px, 5.3, pz));
        for (const f of [-1, 1]) {
          for (let k = 0; k < 3; k++) {
            const y = 5.3 + (1 - k) * 0.45;
            tlights[0][k].push(mt(px + f * 0.27, y, pz));
            tlights[1][k].push(mt(px, y, pz + f * 0.27));
          }
        }
      }
    }
    addInst(tpoleGeo, steelM, tpoles);
    addInst(theadGeo, theadM, theads);
    for (let a = 0; a < 2; a++) {
      for (let k = 0; k < 3; k++) {
        addInst(tlightGeo, LM[a][k], tlights[a][k]);
      }
    }

    group.traverse((obj) => {
      obj.updateMatrix();
      obj.matrixAutoUpdate = false;
      if (obj.isMesh || obj.isInstancedMesh) {
        const isGroundLayer =
          obj.geometry === roadGeo ||
          obj.geometry === unitPlane ||
          obj.geometry === slabGeo ||
          obj.geometry === manholeGeo;
        obj.castShadow = !isGroundLayer;
        obj.receiveShadow = true;
      }
    });

    scene.add(group);
    world.addBody(body);

    return { gx, gz, group, body, disposables };
  }

  const chunks = new Map();
  let lastCenterX = null;
  let lastCenterZ = null;

  function update(playerX, playerZ, simTime) {
    // Cycle traffic lights
    for (let a = 0; a < 2; a++) {
      const t = (simTime + a * 13) % 26;
      const st = t < 9 ? 0 : t < 11 ? 1 : 2;
      for (let k = 0; k < 3; k++) {
        const on = k === 0 ? st === 2 : k === 1 ? st === 1 : st === 0;
        const c = LIGHT_COL[k];
        const f = on ? 1 : 0.04;
        LM[a][k].color.setRGB(c[0] * f, c[1] * f, c[2] * f);
      }
    }

    const cx = Math.round(playerX / CELL);
    const cz = Math.round(playerZ / CELL);
    if (cx === lastCenterX && cz === lastCenterZ) return;
    lastCenterX = cx;
    lastCenterZ = cz;

    groundMesh.position.set(cx * CELL, -0.05, cz * CELL);

    const needed = new Set();
    for (let dx = -CHUNK_RADIUS; dx <= CHUNK_RADIUS; dx++) {
      for (let dz = -CHUNK_RADIUS; dz <= CHUNK_RADIUS; dz++) {
        const gx = cx + dx;
        const gz = cz + dz;
        const key = `${gx},${gz}`;
        needed.add(key);
        if (!chunks.has(key)) {
          chunks.set(key, buildChunk(gx, gz));
        }
      }
    }

    for (const [key, chunk] of chunks) {
      if (!needed.has(key)) {
        scene.remove(chunk.group);
        world.removeBody(chunk.body);
        for (const g of chunk.disposables) g.dispose();
        chunks.delete(key);
      }
    }
  }

  // Build initial chunks around origin
  update(0, 0, 0);

  return {
    roadY: 0.02,
    cellSize: CELL,
    update
  };
}
