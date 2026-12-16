'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Avatar, Seat } from '../../lib/types';

export type Vec = [number, number, number];
type Finish = 'wood' | 'matte' | 'fabric' | 'fur';
export type Parts = Partial<Record<Finish, THREE.BufferGeometry>>;
const palette = { wood: '#ad8057', darkWood: '#76523b', cream: '#eee2cc', sage: '#889577', clay: '#b57b59', leaf: '#7d9160', ink: '#493b31' };
const bookColors = ['#8d9675', '#ac8861', '#d0b88f', '#eee2c9', '#75836e', '#ba936f'];
export const soloSeat = { seatNo: 1, position: [-0.3, 0, -0.4] as Vec, rotation: 0.48 };

// Static objects share a draw call per finish, including their individual colors.
export class Model {
  private parts: Record<Finish, THREE.BufferGeometry[]> = { wood: [], matte: [], fabric: [], fur: [] };
  add(geometry: THREE.BufferGeometry, color: string, finish: Finish = 'matte', position: Vec = [0, 0, 0], rotation: Vec = [0, 0, 0], scale: Vec = [1, 1, 1]) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    if (g !== geometry) geometry.dispose();
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...scale)));
    const c = new THREE.Color(color), authored = g.getAttribute('color'), colors = new Float32Array(g.getAttribute('position').count * 3);
    // A little deeper walnut contrast, with the ambient light supplying warm highlights.
    if (finish === 'wood' && !authored) c.multiplyScalar(0.72);
    for (let i = 0; i < colors.length; i += 3) { const vertex = i / 3; colors[i] = c.r * (authored ? authored.getX(vertex) : 1); colors[i + 1] = c.g * (authored ? authored.getY(vertex) : 1); colors[i + 2] = c.b * (authored ? authored.getZ(vertex) : 1); }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts[finish].push(g);
  }
  box(size: Vec, position: Vec, color: string, finish: Finish = 'wood', radius = 0.025, rotation: Vec = [0, 0, 0]) {
    this.add(radius ? new RoundedBoxGeometry(...size, radius < 0.08 ? 2 : 4, Math.min(radius, ...size.map(n => n / 2))) : new THREE.BoxGeometry(...size), color, finish, position, rotation);
  }
  ball(position: Vec, scale: Vec, color: string, finish: Finish = 'matte', rotation: Vec = [0, 0, 0]) {
    this.add(new THREE.SphereGeometry(1, 24, 16), color, finish, position, rotation, scale);
  }
  cushion(size: Vec, position: Vec, color: string, rotation: Vec = [0, 0, 0]) {
    // A stuffed cushion swells between its seams. A rounded box alone has a flat,
    // plastic-looking centre, so use a softly squared superellipsoid instead.
    const g = new THREE.SphereGeometry(1, 64, 40), p = g.getAttribute('position');
    const signed = (v: number, power: number) => Math.sign(v) * Math.pow(Math.abs(v), power);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const fold = 1 + 0.012 * Math.sin(Math.atan2(z, x) * 28) * Math.pow(Math.abs(y), 8);
      p.setXYZ(i, signed(x, 0.47) * size[0] / 2 * fold, signed(y, 0.47) * size[1] / 2, signed(z, 0.47) * size[2] / 2 * fold);
    }
    g.computeVertexNormals(); this.add(g, color, 'fabric', position, rotation);
  }
  cylinder(position: Vec, radius: number, height: number, color: string, finish: Finish = 'wood', topRadius = radius, rotation: Vec = [0, 0, 0]) {
    this.add(new THREE.CylinderGeometry(topRadius, radius, height, 20), color, finish, position, rotation);
  }
  tube(points: Vec[], radius: number, color: string, finish: Finish = 'matte', segments = 24) {
    this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), segments, radius, 5, false), color, finish);
  }
  build(): Parts {
    const output: Parts = {};
    for (const finish of Object.keys(this.parts) as Finish[]) {
      const list = this.parts[finish];
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      list.forEach(g => g.dispose());
      if (!merged) throw new Error('Incompatible sunroom geometry');
      merged.computeBoundingSphere(); output[finish] = merged;
    }
    return output;
  }
}

export function makeTexture(kind: Finish | 'rug' | 'plaid' | 'plaid-green' | 'view') {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas textures unavailable');
  const size = canvas.width;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size, size);
  // Deterministic texture grain; never changes when React remounts the scene.
  let seed = 37;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  if (kind === 'view') {
    const sky = ctx.createLinearGradient(0, 0, 0, size); sky.addColorStop(0, '#e1e8ce'); sky.addColorStop(1, '#fff0c7');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, size, size);
    ctx.filter = 'blur(16px)';
    for (let i = 0; i < 36; i++) { ctx.fillStyle = ['#afbc8e', '#c6cf9f', '#dce1ae'][i % 3]; ctx.beginPath(); ctx.arc(rand() * size, rand() * size, 20 + rand() * 65, 0, Math.PI * 2); ctx.fill(); }
    ctx.filter = 'none';
    const light = ctx.createRadialGradient(335, 150, 0, 335, 150, 250); light.addColorStop(0, '#fff8d8dd'); light.addColorStop(1, '#fff8d800');
    ctx.fillStyle = light; ctx.fillRect(0, 0, size, size);
  } else if (kind === 'wood') {
    ctx.fillStyle = '#ede6db'; ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 420; i++) {
      ctx.strokeStyle = `rgba(77,58,33,${0.025 + rand() * 0.13})`; ctx.lineWidth = 0.3 + rand() * 1.3;
      const y = rand() * size; ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(70, y + rand() * 12, 150, y - rand() * 12, size, y); ctx.stroke();
    }
  } else {
    if (kind === 'matte' || kind === 'fur') {
      for (let i = 0; i < 32000; i++) { ctx.fillStyle = `rgba(95,72,43,${rand() * 0.07})`; ctx.fillRect(rand() * size, rand() * size, 1.2, 1.2); }
    }
    if (kind === 'rug') {
      ctx.fillStyle = '#ede2c9'; ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = '#a6af90';
      for (let x = 28; x < size - 28; x += 112) for (let y = 28; y < size - 28; y += 112) if ((Math.floor(x / 112) + Math.floor(y / 112)) % 2 === 0) ctx.fillRect(x, y, 112, 112);
    }
    if (kind === 'plaid'||kind==='plaid-green') {
      ctx.fillStyle = kind==='plaid-green'?'#9daa86':'#ca9a71'; ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < size; i += 48) { ctx.fillStyle = '#f0dbb1'; ctx.fillRect(i, 0, 5, size); ctx.fillRect(0, i, size, 5); ctx.fillStyle = kind==='plaid-green'?'#72816180':'#9e775780'; ctx.fillRect(i + 9, 0, 2, size); ctx.fillRect(0, i + 9, size, 2); }
    }
    if (kind !== 'matte' && kind !== 'fur') for (let x = 0; x < size; x += 8) for (let y = 0; y < size; y += 8) {
      ctx.strokeStyle = `rgba(90,75,50,${0.07 + rand() * 0.12})`; ctx.lineWidth = kind === 'fabric' ? 1.3 : 1.6;
      ctx.beginPath(); ctx.moveTo(x + 1, y + 1); ctx.quadraticCurveTo(x + 1, y + 5, x + 4, y + 7); ctx.quadraticCurveTo(x + 7, y + 5, x + 7, y + 1); ctx.stroke();
      ctx.strokeStyle = '#ffffff80'; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(x + 2, y + 1); ctx.lineTo(x + 4, y + 6); ctx.lineTo(x + 6, y + 1); ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  if (kind === 'fabric') texture.repeat.set(1.5, 1.5);
  return texture;
}

export function useFinishes() {
  const materials = useMemo(() => {
    const wood = makeTexture('wood'), fabric = makeTexture('fabric'), plaster = makeTexture('matte'), fur = makeTexture('fur');
    return {
      wood: new THREE.MeshStandardMaterial({ vertexColors: true, map: wood, bumpMap: wood, bumpScale: 0.012, roughness: 0.83 }),
      fabric: new THREE.MeshPhysicalMaterial({ vertexColors: true, map: fabric, bumpMap: fabric, bumpScale: 0.055, roughness: 1, sheen: 0.8, sheenColor: '#e4dcc8', sheenRoughness: 1 }),
      matte: new THREE.MeshStandardMaterial({ vertexColors: true, bumpMap: plaster, bumpScale: 0.018, roughness: 0.93 }),
      fur: new THREE.MeshPhysicalMaterial({ vertexColors: true, bumpMap: fur, bumpScale: 0.008, roughness: 1, sheen: 1, sheenColor: '#f1e4d3', sheenRoughness: 1 }),
    };
  }, []);
  useEffect(() => () => { Object.values(materials).forEach(m => { m.map?.dispose(); if (m.bumpMap !== m.map) m.bumpMap?.dispose(); m.dispose(); }); }, [materials]);
  return materials;
}
export type Materials = ReturnType<typeof useFinishes>;
export function ModelMeshes({ parts, materials }: { parts: Parts; materials: Materials }) {
  return <>{(Object.keys(parts) as Finish[]).map(finish => <mesh key={finish} geometry={parts[finish]} material={materials[finish]} dispose={null} castShadow receiveShadow />)}</>;
}

export function addShelf(m: Model, origin: Vec, width: number, height: number, rotation = 0, rows = 4) {
  const local = new Model();
  local.box([width, height, 0.12], [0, height / 2, -0.22], palette.darkWood);
  for (const side of [-1, 1]) local.box([0.13, height + 0.06, 0.64], [side * width / 2, height / 2, 0], palette.wood);
  for (let row = 0; row <= rows; row++) {
    const y = 0.16 + row * (height - 0.22) / rows;
    local.box([width + 0.12, 0.105, 0.66], [0, y, 0.02], '#b58a61');
    if (row === rows) continue;
    const count = Math.floor((width - 0.15) / 0.18), gap = (width - 0.2) / count;
    for (let i = 0; i < count; i++) {
      const h = Math.min((height - 0.22) / rows - 0.12, 0.37 + (i * 3 + row) % 7 * 0.038);
      const x = -width / 2 + 0.15 + i * gap;
      if (width > 3 && row === 0 && i < 4) continue; // bottom drawer
      if (width > 3 && row === 1 && i > 4 && i < 8) continue; // globe
      if (width > 3 && row === 2 && i > 9 && i < 13) continue; // framed print
      if ((row === 3 || width < 1) && i < 3) {
        local.box([0.55, 0.105, 0.38], [-width / 2 + 0.4, y + 0.12 + i * 0.11, 0.06], bookColors[(i + row) % bookColors.length], 'matte', 0.016, [0, i % 2 ? 0.08 : -0.03, 0]);
        continue;
      }
      const color = bookColors[(i + row * 2) % bookColors.length], lean = i === count - 1 || i % 7 === 5 ? -0.11 : 0;
      local.box([0.13 + (i % 3) * 0.016, h, 0.35], [x, y + 0.055 + h / 2, 0.06], color, 'matte', 0.018, [0, 0, lean]);
      for (const band of [0.18, 0.82]) local.box([0.084, 0.018, 0.007], [x + lean * h * (0.5 - band), y + 0.055 + h * band, 0.24], '#ddc49c', 'matte', 0);
      local.box([0.065, 0.055, 0.007], [x, y + h * 0.64, 0.242], i % 3 ? '#a2a58a' : '#c3a77f', 'matte', 0.003);
    }
  }
  if (width > 3) {
    local.box([0.62, 0.49, 0.40], [-width / 2 + 0.4, 0.45, 0.02], '#a57c50', 'wood', 0.035);
    local.box([0.55, 0.40, 0.03], [-width / 2 + 0.4, 0.45, 0.24], '#bd9468', 'wood', 0.012);
    local.ball([-width / 2 + 0.4, 0.46, 0.28], [0.04, 0.03, 0.03], '#82603d', 'wood');
  }
  append(m, local.build(), origin, [0, rotation, 0]);
}

// Use a separate helper to preserve all vertex colors when merging subassemblies.
export function append(m: Model, parts: Parts, origin: Vec, rotation: Vec = [0, 0, 0], scale: Vec = [1, 1, 1]) {
  for (const finish of Object.keys(parts) as Finish[]) {
    m.add(parts[finish]!, '#fff', finish, origin, rotation, scale);
  }
}

function leaf(m: Model, position: Vec, size: Vec, color: string, rotation: Vec) {
  const local = new Model(), g = new THREE.PlaneGeometry(1, 1, 12, 20), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) * 2, v = 0.5 - p.getY(i);
    p.setXYZ(i, u * size[0] / 2 * Math.pow(Math.sin(Math.PI * v), 0.72), size[1] * (Math.sin(Math.PI * v) - Math.abs(u) * 0.55), (v - 0.5) * size[2]);
  }
  g.computeVertexNormals(); local.add(g, color, 'matte');
  // Thin, curved leaves with a raised midrib, rather than pebble-shaped foliage.
  local.tube([[0, 0, -size[2] / 2], [0, size[1], 0], [0, 0, size[2] / 2]], 0.004, '#a3ad79');
  append(m, local.build(), position, rotation);
}

export function plant(m: Model, origin: Vec, scale = 1, trailing = false) {
  const local = new Model();
  local.cylinder([0, 0.18, 0], 0.19, 0.34, '#c29b72', 'matte', 0.25);
  local.cylinder([0, 0.365, 0], 0.205, 0.025, '#6b5740', 'matte');
  for (let i = 0; i < 17; i++) {
    const a = i * 2.4, r = 0.08 + (i % 3) * 0.12, y = 0.48 + (i % 4) * 0.11;
    leaf(local, [Math.cos(a) * r, y, Math.sin(a) * r], [0.34, 0.075, 0.48], i % 3 ? '#7f905e' : '#a9b27c', [0.38, a, -0.5]);
  }
  if (trailing) for (let stem = 0; stem < 3; stem++) {
    const z = (stem - 1) * 0.19;
    local.tube([[0.1, 0.5, z], [0.44, 0.14, z], [0.45, -0.6, z + 0.05], [0.39, -1.13 + stem * 0.13, z]], 0.012, '#758458');
    for (let leaf = 0; leaf < 8; leaf++) {
      const side = leaf % 2 ? -1 : 1;
      const g = new THREE.SphereGeometry(1, 16, 12);
      local.add(g, leaf % 3 ? '#899967' : '#adb881', 'matte', [0.45, 0.28 - leaf * 0.17, z + side * 0.075], [0.2, 0, side * -0.58], [0.10, 0.17, 0.027]);
    }
  }
  if (scale > 1) {
    for (let row = 0; row < 9; row++) local.add(new THREE.TorusGeometry(0.193 + row * 0.006, 0.010, 5, 32), '#b28d65', 'wood', [0, 0.04 + row * 0.034, 0], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 24; i++) { const a = i * Math.PI * 2 / 24; local.tube([[Math.cos(a) * 0.19, 0.015, Math.sin(a) * 0.19], [Math.cos(a) * 0.22, 0.2, Math.sin(a) * 0.22], [Math.cos(a) * 0.245, 0.35, Math.sin(a) * 0.245]], 0.008, '#d0af83', 'wood'); }
  }
  append(m, local.build(), origin, [0, 0, 0], [scale, scale, scale]);
}

export function arch(radius: number, bottom: number, spring: number, cx = 0) {
  const shape = new THREE.Shape(); shape.moveTo(cx - radius, bottom); shape.lineTo(cx + radius, bottom); shape.lineTo(cx + radius, spring);
  shape.absarc(cx, spring, radius, 0, Math.PI, false); shape.lineTo(cx - radius, bottom); return shape;
}

// Enamel wind bell suspended from the arch, with brass clapper and a paper sail.
export function windBell(m:Model,x:number,y:number,z:number){
  m.tube([[x,y,z],[x,y-.72,z]],.009,'#865c3f');
  m.ball([x,y-.32,z],[.16,.15,.16],'#739b8b');
  m.cylinder([x,y-.39,z],.16,.034,'#e3b464');
  m.ball([x,y-.49,z],[.043,.055,.043],'#b88444');
  m.box([.115,.3,.012],[x,y-.77,z],'#f5e2b0','matte',.004,[.13,.28,0]);
  for(let i=0;i<3;i++)m.ball([x+.014,y-.7-i*.057,z+.016],[.023,.035,.009],'#aa6251');
}

function roomModel() {
  const m = new Model(), w = 6.9, d = 6.4;
  m.box([w + 0.16, 0.43, d + 0.16], [0, -0.25, 0], '#96714f', 'wood', 0.08);
  for (let col = 0; col < 14; col++) for (let row = 0; row < 4; row++)
    m.box([w / 14 - 0.012, 0.065, d / 4 - 0.012], [-w / 2 + (col + 0.5) * w / 14, -0.025, -d / 2 + (row + 0.5) * d / 4], ['#b78e64', '#bf9970', '#c39d73'][(col + row) % 3], 'wood', 0);
  m.box([0.18, 4.1, d + 0.1], [-w / 2, 2.02, 0], '#e4d6bb', 'matte', 0.07);
  const wall = new THREE.Shape(); wall.moveTo(-w / 2, 0); wall.lineTo(w / 2, 0); wall.lineTo(w / 2, 4.1); wall.lineTo(-w / 2, 4.1); wall.closePath();
  wall.holes.push(new THREE.Path(arch(1.15, 1.22, 2.42, 1.22).getPoints(20)));
  m.add(new THREE.ExtrudeGeometry(wall, { depth: 0.16, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.025, bevelSegments: 2, curveSegments: 20 }), '#eddfc6', 'matte', [0, 0, -3.22]);
  m.box([w, 0.13, 0.1], [0, 0.09, -3.08], '#c7a983'); m.box([0.1, 0.13, d], [-3.32, 0.09, 0], '#c7a983');
  // A proper hole and recessed view, rather than a picture pasted onto a solid wall.
  const frame = arch(1.15, 1.2, 2.42, 1.22); frame.holes.push(new THREE.Path(arch(1.03, 1.31, 2.42, 1.22).getPoints(20)));
  m.add(new THREE.ExtrudeGeometry(frame, { depth: 0.13, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2, curveSegments: 20 }), '#b48552', 'wood', [0, 0, -3.05]);
  m.box([0.065, 2.18, 0.08], [1.22, 2.35, -2.95], '#b88b5a');
  m.box([2.12, 0.065, 0.08], [1.22, 2.43, -2.95], '#b88b5a');
  m.box([2.53, 0.1, 0.48], [1.22, 1.18, -2.95], '#bc9064');
  addShelf(m, [-3.03, 0, -0.86], 3.65, 3.38, Math.PI / 2, 4);
  addShelf(m, [2.85, 0, -2.76], 0.79, 2.4, 0, 3);
  addShelf(m, [1.22, 0, -2.76], 2.38, 1.05, 0, 1);
  plant(m, [-3.03, 3.46, -1.95], 0.88, true); plant(m, [-3.03, 3.46, 0.47], 0.82, true);
  plant(m, [2.8, 2.5, -2.75], 0.65, true); plant(m, [2.64, 0, -1.67], 1.42);
  plant(m, [0.35, 1.28, -2.9], 0.64); plant(m, [2.03, 1.28, -2.84], 0.47);
  // Stacks on top of the bookcase and on the window bench.
  for (let i = 0; i < 3; i++) {
    m.box([0.50, 0.075, 0.40], [-3.02, 3.49 + i * 0.08, -1.10], bookColors[i], 'matte', 0.012, [0, i * 0.08, 0]);
    m.box([0.49, 0.08, 0.37], [2.07, 1.17 + i * 0.09, -2.48], bookColors[i + 2], 'matte', 0.014, [0, i * -0.07, 0]);
  }
  // Tiny ceramic cat and leaning botanical print beside the arched window.
  m.ball([0.88, 1.38, -2.61], [0.115, 0.16, 0.09], '#efe0c5');
  m.ball([0.88, 1.55, -2.61], [0.105, 0.09, 0.09], '#efe0c5');
  for (const side of [-1, 1]) { m.ball([0.88 + side * 0.065, 1.65, -2.61], [0.037, 0.067, 0.03], '#eee0c8'); m.ball([0.88 + side * 0.038, 1.56, -2.526], [0.009, 0.012, 0.005], '#977151'); }
  m.box([0.37, 0.52, 0.05], [1.42, 1.43, -2.57], '#ac8254', 'wood', 0.025, [-0.16, 0, -0.08]);
  m.box([0.29, 0.42, 0.013], [1.42, 1.43, -2.53], '#eee1c4', 'matte', 0.015, [-0.16, 0, -0.08]);
  for (let i = 0; i < 4; i++) m.ball([1.42 + (i % 2 ? 0.04 : -0.04), 1.29 + i * 0.08, -2.514], [0.045, 0.019, 0.006], '#8b9970', 'matte', [0, 0, i % 2 ? -0.5 : 0.5]);
  // Small house, framed print, globe and flowers from the reference composition.
  m.box([0.42, 0.43, 0.37], [-3.06, 3.66, -0.70], '#c7a277', 'wood', 0.03);
  m.box([0.37, 0.05, 0.53], [-3.16, 3.93, -0.7], '#b58356', 'wood', 0.012, [0, 0, -0.6]);
  m.box([0.37, 0.05, 0.53], [-2.92, 3.93, -0.7], '#b58356', 'wood', 0.012, [0, 0, 0.6]);
  for (const z of [-0.81, -0.59]) m.box([0.01, 0.1, 0.07], [-2.842, 3.70, z], '#715b41', 'matte', 0);
  m.box([0.01, 0.16, 0.075], [-2.841, 3.56, -0.7], '#806345', 'matte', 0);
  m.ball([-2.74, 1.20, -0.18], [0.20, 0.20, 0.20], '#7e998b');
  for (let i = 0; i < 6; i++) m.ball([-2.56, 1.20 + Math.sin(i * 1.7) * 0.13, -0.18 + Math.cos(i * 1.7) * 0.13], [0.035, 0.05, 0.075], '#c5b282');
  m.cylinder([-2.74, 0.96, -0.18], 0.13, 0.07, '#b6965d');
  m.box([0.045, 0.48, 0.38], [-2.70, 2.08, -1.15], '#b59669', 'wood', 0.025, [0, 0, -0.1]);
  m.box([0.012, 0.39, 0.29], [-2.66, 2.08, -1.15], '#e4d7b8', 'matte');
  m.ball([-2.65, 2.1, -1.15], [0.009, 0.115, 0.065], '#8b9970');
  m.ball([0.60, 1.47, -2.75], [0.16, 0.20, 0.14], '#9f9e67');
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4, x = 0.6 + Math.cos(a) * 0.19, z = -2.75 + Math.sin(a) * 0.17, y = 1.88 + (i % 4) * 0.055;
    m.tube([[0.6, 1.62, -2.75], [x, 1.78, z], [x, y, z]], 0.006, '#8a915e');
    m.ball([x, y, z], [0.035, 0.027, 0.035], '#eee3c7');
  }
  // Two botanical pictures and a hanging green lamp fill the quiet rear-wall corner.
  for (const [x, y, size] of [[-0.72, 3.05, 0.7], [-1.2, 2.24, 0.46]]) {
    m.box([size, size * 1.18, 0.09], [x, y, -2.96], '#b58b59');
    m.box([size * 0.82, size * 1.0, 0.02], [x, y, -2.90], '#eee0c4', 'matte');
    for (let i = 0; i < 4; i++) m.ball([x + (i % 2 ? 0.07 : -0.07), y - size * 0.2 + i * size * 0.13, -2.88], [size * 0.12, size * 0.045, 0.007], '#8e9a71', 'matte', [0, 0, i % 2 ? 0.5 : -0.5]);
  }
  m.tube([[-0.14, 2.7, -2.91], [-0.14, 3.04, -2.88], [-0.14, 3.06, -2.61], [-0.14, 2.91, -2.48]], 0.025, '#8b7750');
  m.cylinder([-0.14, 2.80, -2.48], 0.23, 0.29, '#7d8a66', 'matte', 0.085);
  m.ball([-0.14, 2.66, -2.48], [0.10, 0.09, 0.10], '#ffdda2');
  // Pinboard scraps underneath the warm wall lamp.
  for (let i = 0; i < 4; i++) {
    const x = -0.12 + i % 2 * 0.15, y = 2.37 - Math.floor(i / 2) * 0.22;
    m.box([0.18, 0.25, 0.008], [x, y, -3.005], '#d9bc87', 'matte', 0.003, [0, 0, (i - 1.5) * 0.07]);
    for (let line = 0; line < 4; line++) m.box([0.105, 0.007, 0.006], [x, y + 0.06 - line * 0.04, -2.995], '#ba9c70', 'matte', 0);
  }
  // Left bedside cabinet and brass mushroom lamp.
  m.box([0.85, 0.83, 0.75], [-2.73, 0.45, 1.8], '#a78058', 'wood', 0.04);
  for (const y of [0.24, 0.62]) { m.box([0.035, 0.29, 0.65], [-2.285, y + 0.1, 1.8], '#bd9469'); m.ball([-2.25, y + 0.1, 1.8], [0.04, 0.035, 0.06], '#795938'); }
  plant(m, [-2.66, 0.91, 2.03], 0.56);
  for (let i = 0; i < 3; i++) m.box([0.56, 0.07, 0.4], [-2.61, 0.92 + i * 0.075, 1.49], bookColors[i + 2], 'matte', 0.012);
  m.cylinder([-2.61, 1.17, 1.49], 0.14, 0.06, '#ae8653'); m.cylinder([-2.61, 1.35, 1.49], 0.033, 0.34, '#ae8653');
  // Small reading table, real cup handle and stacked books.
  const tableX = 1.18, tableZ = -0.16;
  m.cylinder([tableX, 0.93, tableZ], 0.44, 0.12, '#b58a61');
  for (const a of [0, 2.1, 4.2]) m.cylinder([tableX + Math.cos(a) * 0.25, 0.45, tableZ + Math.sin(a) * 0.25], 0.038, 0.86, '#95714e');
  m.cylinder([tableX + 0.04, 1.08, tableZ - 0.04], 0.12, 0.22, '#efe3ca', 'matte', 0.13);
  m.cylinder([tableX + 0.04, 1.195, tableZ - 0.04], 0.10, 0.005, '#775441', 'matte');
  m.add(new THREE.TorusGeometry(0.073, 0.019, 10, 20), '#eee1c6', 'matte', [tableX + 0.19, 1.09, tableZ - 0.04]);
  for (const side of [-1, 1]) m.ball([tableX + 0.04 + side * 0.028, 1.08, tableZ + 0.084], [0.023, 0.04, 0.003], '#93a079', 'matte', [0, 0, side * 0.5]);
  // Cable-knit footstool: interlaced raised yarn, not a smooth painted sphere.
  const stoolX = 0.54, stoolZ = 1.0;
  m.ball([stoolX, 0.36, stoolZ], [0.68, 0.36, 0.62], '#e4d7bc', 'fabric');
  for (let i = 0; i < 32; i++) for (const side of [-1, 1]) {
    const points: Vec[] = [];
    for (let j = 0; j <= 40; j++) {
      const t = 0.10 + j / 40 * 2.48, wave = Math.sin(t * 22 + side * Math.PI / 2), a = i * Math.PI * 2 / 32 + side * 0.022 + wave * 0.015;
      points.push([stoolX + Math.cos(a) * 0.69 * Math.sin(t), 0.36 + Math.cos(t) * 0.37 + Math.cos(t * 22) * 0.006, stoolZ + Math.sin(a) * 0.63 * Math.sin(t)]);
    }
    m.tube(points, 0.014, side === 1 ? '#e8dcc3' : '#daccb0', 'fabric', 96);
  }
  for (let i = 0; i < 3; i++) { m.box([0.57, 0.075, 0.42], [stoolX + i * 0.024, 0.74 + i * 0.082, stoolZ], bookColors[i], 'matte', 0.013, [0, i ? 0.13 : -0.05, 0]); m.box([0.50, 0.046, 0.423], [stoolX + i * 0.024, 0.74 + i * 0.082, stoolZ], '#e7d9bc', 'matte', 0); }
  // Small entrance step and woven runner are part of the miniature room, not UI.
  m.box([1.44, 0.13, 0.5], [-0.3, -0.22, 3.34], '#ac8258', 'wood', 0.03);
  m.box([1.25, 0.06, 0.55], [-0.3, -0.12, 3.3], '#e4d7bc', 'fabric', 0.025);
  for (const x of [-1.17, 0.57]) m.box([0.15, 0.14, 0.72], [x, -0.13, 3.27], '#a77c54', 'wood', 0.025);
  windBell(m,1.22,3.52,-2.87);
  // Open herbarium with sewn binding, pressed leaves and ribbon on the rug.
  const album=new Model();
  album.box([1.04,.055,.72],[0,.028,0],'#476e62','matte',.018);
  for(const side of [-1,1]){
    album.box([.48,.066,.66],[side*.25,.095,0],'#ffefcb','matte',.012,[0,0,side*.055]);
    for(let i=0;i<6;i++)album.box([.28-i%3*.025,.006,.012],[side*.25,.142,.06+i*.038],'#a18b6d','matte',0);
    for(let i=0;i<5;i++)album.ball([side*.25+.053*Math.cos(i*1.257),.145,-.14+.053*Math.sin(i*1.257)],[.055,.01,.035],side<0?'#c98265':'#79956c','matte',[0,-i*1.257,0]);
    album.ball([side*.25,.16,-.14],[.037,.016,.037],'#e6b05c');
  }
  album.box([.036,.012,.56],[.014,.136,.18],'#ad5034','fabric');
  append(m,album.build(),[1.52,.087,1.94],[0,-.31,0]);
  // Quiet wall print facing into the room.
  m.box([0.09, 0.84, 0.66], [-3.31, 2.32, 1.9], '#a77b4e');
  m.box([0.02, 0.71, 0.54], [-3.245, 2.32, 1.9], '#e9ddc4', 'matte');
  for (let i = 0; i < 5; i++) m.ball([-3.22, 2.08 + i * 0.1, 1.9 + (i % 2 ? -0.07 : 0.07)], [0.012, 0.055, 0.1], '#8e9a74', 'matte', [i % 2 ? 0.5 : -0.5, 0, 0]);
  plant(m, [-3.14, 2.75, 2.55], 0.43, true);
  // Sleeping pet is decoration, never an occupied reading seat.
  m.ball([-1.05, 0.18, 0.85], [0.36, 0.17, 0.24], '#dfc9ab', 'fur'); m.ball([-0.78, 0.19, 0.96], [0.19, 0.17, 0.18], '#e9dbc2', 'fur');
  for (const side of [-1, 1]) { m.ball([-0.78 + side * 0.11, 0.34, 0.955], [0.07, 0.09, 0.06], '#b59574'); m.ball([-0.78 + side * 0.063, 0.2, 1.121], [0.028, 0.006, 0.009], palette.ink); }
  m.ball([-0.78, 0.155, 1.133], [0.019, 0.014, 0.012], palette.ink);
  // Thick bound edge and short yarn fringe make the rug sit above the floor.
  for (const z of [-0.925, 2.725]) m.tube([[-2.1, 0.062, z], [0.05, 0.062, z], [2.2, 0.062, z]], 0.025, '#e4d8bd', 'fabric');
  for (const x of [-2.1, 2.2]) m.tube([[x, 0.062, -0.925], [x, 0.062, 0.9], [x, 0.062, 2.725]], 0.025, '#e4d8bd', 'fabric');
  for (let i = 0; i < 56; i++) for (const z of [-0.95, 2.75]) m.tube([[-2.03 + i * 0.075, 0.048, z], [-2.03 + i * 0.075, 0.045, z + (z < 0 ? -0.09 : 0.09)]], 0.011, '#e6d9bf', 'fabric');
  return m.build();
}

export function TexturedRug() {
  const map = useMemo(() => makeTexture('rug'), []);
  const pile = useMemo(() => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.025, 0, 0), new THREE.Vector3(0, 0.032, 0.014), new THREE.Vector3(0.025, 0, 0)]), 6, 0.015, 5, false), []);
  const tufts = useRef<THREE.InstancedMesh>(null);
  useEffect(() => {
    const mesh = tufts.current; if (!mesh) return;
    const matrix = new THREE.Matrix4(); let index = 0;
    for (let x = 0; x < 72; x++) for (let z = 0; z < 64; z++) {
      const px = -2.09 + x * 0.06, pz = -0.88 + z * 0.056;
      matrix.compose(new THREE.Vector3(px, 0.066 + Math.sin(x * 71 + z * 37) * 0.005, pz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(x * 31 + z * 47) * 0.45), new THREE.Vector3(1, 1, 1)); mesh.setMatrixAt(index, matrix);
      const u = (px + 2.125) / 4.35 * 512, v = (2.725 - pz) / 3.65 * 512;
      const green = u > 28 && u < 484 && v > 28 && v < 484 && (Math.floor(u / 112) + Math.floor(v / 112)) % 2 === 0;
      mesh.setColorAt(index++, new THREE.Color(green ? '#aab292' : '#ede0c5'));
    }
    mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, []);
  useEffect(() => () => map.dispose(), [map]);
  useEffect(() => () => pile.dispose(), [pile]);
  return <>
    <mesh position={[0.05, 0.045, 0.9]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[4.35, 3.65]} /><meshStandardMaterial map={map} bumpMap={map} bumpScale={0.06} roughness={1} /></mesh>
    <instancedMesh ref={tufts} args={[pile, undefined, 72 * 64]} castShadow receiveShadow><meshPhysicalMaterial roughness={1} sheen={0.8} sheenColor="#e8dfcc" sheenRoughness={1} /></instancedMesh>
  </>;
}

type FuzzSurface = { position: Vec; radii: Vec; color: string; count: number; face?: boolean };
// Instanced short fibres give the silhouettes an actual soft edge. This is
// geometry, not a flat image, and continues to react to the room's real light.
function SoftFibers({ surfaces, fox = false }: { surfaces: FuzzSurface[]; fox?: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null), count = surfaces.reduce((sum, s) => sum + s.count, 0);
  const geometry = useMemo(() => new THREE.ConeGeometry(0.0014, 0.014, 3, 1, true), []);
  useEffect(() => {
    if (!mesh.current) return;
    const matrix = new THREE.Matrix4(), axis = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3(), quaternion = new THREE.Quaternion();
    let index = 0;
    for (const surface of surfaces) for (let i = 0; i < surface.count; i++) {
      const random = Math.sin(i * 97.17 + 1) * 43758.5453, jitter = random - Math.floor(random);
      const y = 1 - 2 * (i + jitter) / surface.count, a = i * 2.39996322973 + jitter * 0.7, r = Math.sqrt(1 - y * y), x = Math.cos(a) * r, z = Math.sin(a) * r;
      normal.set(x / surface.radii[0], y / surface.radii[1], z / surface.radii[2]).normalize(); quaternion.setFromUnitVectors(axis, normal);
      const face = surface.face && z * 0.86 + y * 0.43 + x * 0.20 > 0.24;
      const length = face ? 0.001 : 0.65 + (Math.sin(i * 91.7) + 1) * 0.32;
      const p = new THREE.Vector3(surface.position[0] + x * surface.radii[0], surface.position[1] + y * surface.radii[1], surface.position[2] + z * surface.radii[2]).addScaledVector(normal, 0.006 * length);
      // Omit facial fibres in all dimensions: flattening a cone only in Y
      // leaves dark triangular speckles on the face at this viewing distance.
      matrix.compose(p, quaternion, new THREE.Vector3(face ? 0.001 : 1, length, face ? 0.001 : 1)); mesh.current.setMatrixAt(index, matrix);
      const patch = fox && surface.face && x < -0.20 && y > 0.13 && z > 0.20;
      const color = new THREE.Color(patch ? '#caa276' : surface.color).multiplyScalar(0.90 + (Math.sin(i * 51.7) + 1) * 0.05);
      mesh.current.setColorAt(index++, color);
    }
    mesh.current.instanceMatrix.needsUpdate = true; if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true; mesh.current.computeBoundingSphere();
  }, [surfaces, fox]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <instancedMesh ref={mesh} args={[geometry, undefined, count]} receiveShadow><meshPhysicalMaterial roughness={1} sheen={1} sheenColor="#f2e4ce" sheenRoughness={1} /></instancedMesh>;
}

const sleepingFur: FuzzSurface[] = [{ position: [-1.05, 0.18, 0.85], radii: [0.36, 0.17, 0.24], color: '#dfc9ab', count: 4500 }, { position: [-0.78, 0.19, 0.96], radii: [0.19, 0.17, 0.18], color: '#e9dbc2', count: 3000, face: true }];

export function UpholsteryNap({ surface }: { surface: THREE.BufferGeometry }) {
  const mesh = useRef<THREE.InstancedMesh>(null), count = 22000;
  const geometry = useMemo(() => new THREE.ConeGeometry(0.0018, 0.014, 3, 1, true), []);
  useEffect(() => {
    if (!mesh.current) return;
    const positions = surface.getAttribute('position'), normals = surface.getAttribute('normal'), colors = surface.getAttribute('color');
    const areas: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); let area = 0;
    for (let i = 0; i < positions.count; i += 3) {
      a.fromBufferAttribute(positions, i); b.fromBufferAttribute(positions, i + 1); c.fromBufferAttribute(positions, i + 2);
      area += b.sub(a).cross(c.sub(a)).length() / 2; areas.push(area);
    }
    let seed = 761; const rand = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647; };
    const matrix = new THREE.Matrix4(), point = new THREE.Vector3(), normal = new THREE.Vector3(), axis = new THREE.Vector3(0, 1, 0), quaternion = new THREE.Quaternion();
    for (let i = 0; i < count; i++) {
      const choice = rand() * area; let lo = 0, hi = areas.length - 1;
      while (lo < hi) { const mid = (lo + hi) >>> 1; if (areas[mid] < choice) lo = mid + 1; else hi = mid; }
      const start = lo * 3, u = Math.sqrt(rand()), v = rand(), weights = [1 - u, u * (1 - v), u * v];
      point.set(0, 0, 0); normal.set(0, 0, 0); const color = new THREE.Color().setRGB(0, 0, 0);
      for (let k = 0; k < 3; k++) {
        point.addScaledVector(a.fromBufferAttribute(positions, start + k), weights[k]); normal.addScaledVector(a.fromBufferAttribute(normals, start + k), weights[k]);
        color.r += colors.getX(start + k) * weights[k]; color.g += colors.getY(start + k) * weights[k]; color.b += colors.getZ(start + k) * weights[k];
      }
      normal.normalize(); point.addScaledVector(normal, 0.004); quaternion.setFromUnitVectors(axis, normal);
      matrix.compose(point, quaternion, new THREE.Vector3(1, 0.7 + rand() * 0.5, 1)); mesh.current.setMatrixAt(i, matrix); mesh.current.setColorAt(i, color);
    }
    mesh.current.instanceMatrix.needsUpdate = true; if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true; mesh.current.computeBoundingSphere();
  }, [surface]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <instancedMesh ref={mesh} args={[geometry, undefined, count]} receiveShadow><meshPhysicalMaterial roughness={1} sheen={1} sheenColor="#d9dbc3" sheenRoughness={1} /></instancedMesh>;
}

export function GroundContact() {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas textures unavailable');
    const shadow = ctx.createRadialGradient(128, 128, 46, 128, 128, 128); shadow.addColorStop(0, '#80654b66'); shadow.addColorStop(0.65, '#80654b28'); shadow.addColorStop(1, '#80654b00');
    ctx.fillStyle = shadow; ctx.fillRect(0, 0, 256, 256); const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; return map;
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return <mesh position={[0, -0.48, 0]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[10, 9]} /><meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} /></mesh>;
}

type SoloSeatProps = { seat?: Seat; onSeat: (n: number) => void; currentUserId?: string; lowPower: boolean; currentUserBookTint?: string };

export function SoloSunroom(props: SoloSeatProps) {
  const materials = useFinishes(), parts = useMemo(roomModel, []), view = useMemo(() => makeTexture('view'), []);
  const viewGeometry = useMemo(() => {
    const geometry = new THREE.ShapeGeometry(arch(1.14, 1.22, 2.42, 1.22), 24), uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.08) / 2.28, (uv.getY(i) - 1.22) / 2.35);
    return geometry;
  }, []);
  useEffect(() => () => { Object.values(parts).forEach(g => g?.dispose()); view.dispose(); viewGeometry.dispose(); }, [parts, view, viewGeometry]);
  return <group>
    <GroundContact />
    <ModelMeshes parts={parts} materials={materials} />
    <mesh geometry={viewGeometry} position={[0, 0, -3.24]}><meshBasicMaterial map={view} toneMapped={false} /></mesh>
    <TexturedRug />
    <SoftFibers surfaces={sleepingFur} />
    <SoloArmchair {...props} materials={materials} />
    <mesh position={[-2.61, 1.62, 1.49]} scale={[0.27, 0.2, 0.27]}><sphereGeometry args={[1, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color="#ffdf9b" emissive="#ffc778" emissiveIntensity={0.6} roughness={0.8} /></mesh>
    <pointLight position={[-2.48, 1.71, 1.49]} color="#ffca80" intensity={3.2} distance={4.3} decay={2} />
    <pointLight position={[-0.14, 2.60, -2.40]} color="#ffcc83" intensity={2.4} distance={3.3} decay={2} />
    <mesh position={[1.08, 0.018, -1.55]} rotation={[-Math.PI / 2, 0, -0.4]}><planeGeometry args={[1.8, 2.1]} /><meshBasicMaterial color="#ffe4a0" transparent opacity={0.12} depthWrite={false} /></mesh>
  </group>;
}

function chairModel(cream = false) {
  const m = new Model();
  for (const x of [-0.49, 0.49]) for (const z of [-0.34, 0.38]) m.cylinder([x, 0.17, z], 0.065, 0.32, '#94704b');
  m.cushion([1.32, 0.40, 1.23], [0, 0.47, 0.015], '#849171');
  m.cushion([1.5, 1.36, 0.57], [0, 1.08, -0.42], palette.sage, [-0.12, 0, 0]);
  m.cushion([1.04, 0.30, 1.05], [0, 0.74, 0.09], '#99a284');
  m.cushion([1.05, 0.93, 0.34], [0, 1.17, -0.15], '#98a185', [-0.12, 0, 0]);
  for (const side of [-1, 1]) m.cushion([0.45, 0.65, 1.24], [side * 0.64, 0.77, 0.06], '#8d9a7c');
  // Upholstery piping follows the cushion edges instead of drawing flat lines on them.
  m.tube([[-0.43, 0.82, 0.49], [0, 0.83, 0.55], [0.43, 0.82, 0.49]], 0.012, '#84906f', 'fabric');
  for (const side of [-1, 1]) m.tube([[side * 0.65, 1.07, -0.39], [side * 0.65, 1.1, 0.08], [side * 0.65, 1.03, 0.56]], 0.012, '#758460', 'fabric');
  const parts = m.build();
  if (cream && parts.fabric) {
    const colors = parts.fabric.getAttribute('color'), target = new THREE.Color('#d8cbb0');
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, target.r, target.g, target.b);
  }
  return parts;
}

// Follow the same superellipsoid cross-section as the upholstered arm.
// Keep the throw in front of the backrest and outside the reader's seat.
export function clothGeometry(sofa = false) {
  const g = new THREE.PlaneGeometry(0.82, 0.94, 28, 28), pos = g.getAttribute('position');
  const cx = sofa ? -0.65 : -0.64, cy = sofa ? 0.80 : 0.77;
  const rx = sofa ? 0.22 : 0.225, ry = sofa ? 0.33 : 0.325, cz = sofa ? 0.03 : 0.06;
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) + 0.41) / 0.82, v = (pos.getY(i) + 0.47) / 0.94;
    const z = 0.18 + v * 0.40;
    const slice = Math.pow(Math.sqrt(1 - Math.pow(Math.abs((z - cz) / 0.62), 2 / 0.47)), 0.47);
    const theta = Math.PI - Math.max(0, (u - 0.2) / 0.8) * (Math.PI - 0.95);
    const c = Math.cos(theta), h = Math.sin(theta);
    const offset = 0.008 + 0.001 * (1 + Math.sin(v * Math.PI * 10));
    const x = cx + Math.sign(c) * Math.pow(Math.abs(c), 0.47) * rx * slice + c * offset;
    const y = u < 0.2 ? cy - 0.40 + u / 0.2 * 0.40
      : cy + Math.pow(Math.max(0, h), 0.47) * ry * slice + h * offset;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals(); return g;
}

function plushModel(avatar: Avatar, head: boolean) {
  const m = new Model(), fox = avatar === 'fox', bear=avatar==='bear', panda=avatar==='panda', sheep=avatar==='sheep', dog=avatar==='dog', rabbit=avatar==='rabbit';
  const fur = bear ? '#aa876a' : '#efe2ce', cream = '#f1e2c6', sweater=fox||rabbit?'#bd8b59':panda||bear?'#879276':dog?'#c7b591':'#ba9166';
  if (head) {
    const head = new THREE.SphereGeometry(1, 48, 32), pos = head.getAttribute('position'), colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { const patch = fox && pos.getX(i) < -0.20 && pos.getY(i) > 0.13 && pos.getZ(i) > 0.20; const c = new THREE.Color(patch ? '#caa276' : fur); colors.set([c.r, c.g, c.b], i * 3); }
    head.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    m.add(head, '#fff', 'fur', [0, 0, 0], [0, 0, 0], [0.43, 0.39, 0.36]);
    for (const side of [-1, 1]) {
      if (fox) {
        const ear = new THREE.Shape(); ear.moveTo(-0.13, -0.11); ear.quadraticCurveTo(-0.17, -0.04, -0.075, 0.19); ear.quadraticCurveTo(-0.03, 0.25, 0.03, 0.19); ear.lineTo(0.15, -0.10); ear.quadraticCurveTo(0.03, -0.14, -0.13, -0.11);
        m.add(new THREE.ExtrudeGeometry(ear, { depth: 0.10, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 4, curveSegments: 12 }), '#d7b58c', 'fur', [side * 0.275, 0.285, -0.035], [0, 0, side * -0.24], [0.83, 0.83, 0.83]);
        m.ball([side * 0.275, 0.34, 0.077], [0.053, 0.07, 0.012], '#d9ad99');
      }
      else if(rabbit){m.ball([side*.15,.48,-.045],[.088,.28,.09],fur,'fur',[0,0,side*-.10]);m.ball([side*.15,.49,.035],[.040,.20,.014],'#d9bca8');}
      else if(dog){m.ball([side*.35,.02,-.015],[.15,.23,.115],'#c9a075','fur',[0,0,side*.15]);}
      else { m.ball([side * (panda?.31:.275), panda?.34:.265, -0.03], [0.125, 0.14, 0.075], panda?'#36362f':fur, 'fur'); if(!panda&&!sheep)m.ball([side * 0.275, 0.265, 0.04], [0.065, 0.075, 0.015], '#d5b28e'); }
      if(panda)m.ball([side*.15,.025,.311],[.10,.13,.034],'#36362f','fur',[0,0,side*-.30]);
      m.ball([side * 0.14, 0.010, 0.333], [0.039, 0.043, 0.015], '#513a2b');
      m.ball([side * 0.14 + 0.010, 0.025, 0.348], [0.008, 0.009, 0.003], '#fff2d9');
      m.ball([side * 0.235, -0.075, 0.294], [0.036, 0.013, 0.004], '#dcb49e');
    }
    m.ball([0, -0.10, 0.328], [0.14, 0.08, 0.034], cream, 'fur');
    const nose = new THREE.Shape(); nose.moveTo(-0.022, 0.013); nose.quadraticCurveTo(0, 0.023, 0.022, 0.013); nose.quadraticCurveTo(0.02, 0, 0, -0.017); nose.quadraticCurveTo(-0.02, 0, -0.022, 0.013);
    m.add(new THREE.ExtrudeGeometry(nose, { depth: 0.008, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 2 }), '#b5856a', 'matte', [0, -0.083, 0.36]);
    m.tube([[0, -0.106, 0.363], [0, -0.122, 0.364], [-0.019, -0.129, 0.359]], 0.003, '#ad8a6d');
    m.tube([[0, -0.122, 0.364], [0.012, -0.130, 0.359], [0.020, -0.125, 0.356]], 0.003, '#ad8a6d');
    if(sheep){for(let i=0;i<90;i++){const y=1-2*(i+.5)/90,a=i*2.4,r=Math.sqrt(1-y*y),z=Math.sin(a)*r;if(z>.48&&y<.45)continue;m.ball([Math.cos(a)*.42*r,y*.38,z*.35],[.067,.067,.063],'#f2e7d1','fur');}for(const side of [-1,1])m.ball([side*.37,-.045,.035],[.15,.085,.08],'#d3b491','fur',[0,0,side*.15]);}
  } else {
    m.ball([0, 1.08, 0.10], [0.37, 0.34, 0.31], sweater, 'fabric');
    m.cylinder([0, 1.32, 0.09], 0.24, 0.10, sweater, 'fabric');
    for (let i = 0; i < 17; i++) { const a = i * Math.PI * 2 / 17; m.tube([[Math.cos(a) * 0.255, 1.31, 0.09 + Math.sin(a) * 0.255], [Math.cos(a) * 0.27, 1.35, 0.09 + Math.sin(a) * 0.27], [Math.cos(a) * 0.255, 1.37, 0.09 + Math.sin(a) * 0.255]], 0.012, fox ? '#d4a879' : '#a3ab8c', 'fabric'); }
    for (const side of [-1, 1]) {
      m.ball([side * 0.23, 0.86, 0.43], [0.14, 0.13, 0.17], cream, 'fur', [-0.3, 0, side * -0.08]);
      m.ball([side * 0.32, 1.12, 0.32], [0.13, 0.18, 0.13], sweater, 'fabric', [-0.65, 0, side * 0.15]);
      m.ball([side * 0.29, 1.17, 0.51], [0.09, 0.075, 0.08], cream, 'fur');
    }
    if (fox) m.ball([0.26, 0.78, -0.07], [0.15, 0.28, 0.19], fur, 'fur', [0, 0, -0.6]);
  }
  return m.build();
}

export function PlushReader({ seat, lowPower, materials, tint }: { seat: Seat; lowPower: boolean; materials: Materials; tint?: string }) {
  const head = useRef<THREE.Group>(null), breathing = useRef<THREE.Group>(null), page = useRef<THREE.Group>(null);
  const resting = seat.state !== 'reading';
  const headParts = useMemo(() => plushModel(seat.avatar, true), [seat.avatar]), bodyParts = useMemo(() => plushModel(seat.avatar, false), [seat.avatar]);
  const bookColor=tint||(seat.avatar==='dog'?'#b8795d':'#77866a');
  const book = useMemo(() => { const m = new Model(); for (const side of [-1, 1]) { m.box([0.29, 0.023, 0.48], [side * 0.145, 0, 0], bookColor, 'matte', 0.008, [0, 0, side * 0.12]); m.box([0.26, 0.035, 0.45], [side * 0.145, 0.026, 0], '#f3e7cd', 'matte', 0.004, [0, 0, side * 0.12]); for (let i = 0; i < 7; i++) m.box([0.19, 0.001, 0.007], [side * 0.145, 0.062, -0.16 + i * 0.045], '#bdad8e', 'matte', 0); } m.box([0.025, 0.04, 0.48], [0, 0, 0], bookColor, 'matte', 0.008); return m.build(); }, [bookColor]);
  useEffect(() => () => Object.values(headParts).forEach(g => g?.dispose()), [headParts]);
  useEffect(() => () => Object.values(bodyParts).forEach(g => g?.dispose()), [bodyParts]);
  useEffect(() => () => Object.values(book).forEach(g => g?.dispose()), [book]);
  const fur = useMemo<FuzzSurface[]>(() => [{ position: [0, 0, 0], radii: [0.43, 0.39, 0.36], color: seat.avatar === 'bear' ? '#aa876a' : '#efe2ce', count: 14000, face: true }], [seat.avatar]);
  useFrame(({ clock }) => {
    if (lowPower || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = clock.elapsedTime + seat.seatNo * 1.77;
    if (breathing.current) breathing.current.position.y = Math.sin(t * 1.1) * 0.009;
    if (head.current) { head.current.rotation.x = (resting ? -0.03 : 0.12) + Math.sin(t * 0.4) * 0.01; head.current.rotation.z = (resting ? 0.1 : 0) + Math.sin(t * 0.3) * 0.012; }
    const cycle = t % 22;
    if (page.current) page.current.rotation.z = !resting && cycle < 1.5 ? Math.sin(cycle / 1.5 * Math.PI) * 2.7 : 0.1;
  });
  return <group ref={breathing}>
    <ModelMeshes parts={bodyParts} materials={materials} />
    <group ref={head} position={[0, 1.57, 0.13]} rotation={[resting ? -0.03 : 0.12, 0, resting ? 0.1 : 0]}><ModelMeshes parts={headParts} materials={materials} /><SoftFibers surfaces={fur} fox={seat.avatar === 'fox'} /></group>
    <group position={[0, 1.18, 0.59]} rotation={[-1.36, 0, 0]}><ModelMeshes parts={book} materials={materials} /><group ref={page} position={[0, 0.067, 0]}><mesh position={[0.13, 0, 0]}><boxGeometry args={[0.26, 0.003, 0.45]} /><meshStandardMaterial color="#fff0d3" roughness={1} /></mesh></group></group>
  </group>;
}

export function SoloArmchair({ seat, onSeat, currentUserId, lowPower, currentUserBookTint, materials, location = soloSeat, cream = false, scale = 1.28 }: SoloSeatProps & { materials: Materials; location?: { seatNo: number; position: Vec; rotation: number }; cream?: boolean; scale?: number }) {
  const parts = useMemo(() => chairModel(cream), [cream]), plaid = useMemo(() => makeTexture(cream?'plaid-green':'plaid'), [cream]), [hover, setHover] = useState(false);
  const blanket = useMemo(() => clothGeometry(), []), pillow = useMemo(() => new RoundedBoxGeometry(0.48, 0.50, 0.20, 4, 0.09), []);
  const mine = seat?.userId === currentUserId && !!seat;
  useEffect(() => () => { Object.values(parts).forEach(g => g?.dispose()); plaid.dispose(); blanket.dispose(); pillow.dispose(); }, [parts, plaid, blanket, pillow]);
  const over = (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); if (!seat) setHover(true); };
  return <group name={`seat-${location.seatNo}`} position={location.position} rotation={[0, location.rotation, 0]} scale={scale}>
    {/* Raycast the chair envelope, never tens of thousands of individual fibres. */}
    <mesh visible={false} position={[0,.9,0]} onPointerOver={over} onPointerOut={()=>setHover(false)} onClick={e=>{e.stopPropagation();if(!seat&&e.delta<4)onSeat(location.seatNo);}}><boxGeometry args={[1.75,1.8,1.5]}/><meshBasicMaterial/></mesh>
    <ModelMeshes parts={parts} materials={materials} />
    {parts.fabric && <UpholsteryNap surface={parts.fabric} />}
    <mesh geometry={blanket} scale={[cream?-1:1,1,1]} castShadow receiveShadow><meshStandardMaterial map={plaid} bumpMap={plaid} bumpScale={0.03} roughness={1} side={THREE.DoubleSide} /></mesh>
    {/* Park the occupied cushion on the front arm, clear of the tilted backrest. */}
    <mesh geometry={pillow} position={seat ? [cream ? 0.64 : -0.64, 1.195, 0.28] : [cream ? 0.13 : -0.13, 1.155, 0.24]} rotation={seat ? [-Math.PI / 2, 0, 0] : [-0.17, 0, cream ? -0.11 : 0.11]} castShadow receiveShadow><meshStandardMaterial map={plaid} bumpMap={plaid} bumpScale={0.025} roughness={1} /></mesh>
    <mesh position={[0, 0.023, 0.07]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.89, 0.92, 48]} /><meshBasicMaterial color={mine ? '#69865f' : '#a6b394'} transparent opacity={mine ? 0.46 : hover ? 0.44 : 0} depthWrite={false} /></mesh>
    {seat ? <group scale={[0.9, 1, 1]}><PlushReader seat={seat} lowPower={lowPower} materials={materials} tint={mine ? currentUserBookTint : undefined} /></group> : <mesh position={[cream ? -0.25 : 0.25, 0.915, 0.26]} rotation={[0, cream ? -0.18 : 0.18, 0]}><boxGeometry args={[0.33, 0.055, 0.42]} /><meshStandardMaterial color="#ad8e69" roughness={1} /></mesh>}
  </group>;
}
