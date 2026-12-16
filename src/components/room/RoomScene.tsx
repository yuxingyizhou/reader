'use client';

import { Component, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {useIntersectionActive} from '../../lib/use-intersection-active';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import * as THREE from 'three';
import type { Avatar, Seat } from '../../lib/types';
import RoomPoster from './RoomPoster';
import RoomFallback, { SeatButton } from './RoomFallback';
import type { RoomSceneProps } from './RoomFallback';
import { SoloSunroom, soloSeat } from './SoloSunroom';
import { SharedSunroom, duoSeats, groupSeats } from './SharedSunroom';
import SunroomEffects from './SunroomEffects';
import './scene.css';

export type { RoomSceneProps } from './RoomFallback';
type Vec = [number, number, number];
type SeatLocation = { seatNo: number; position: Vec; rotation: number; labelHeight?: number; readerX?: number; scale?: number };
type SeatProjection = { seatNo: number; x: number; y: number };

const bookColors = ['#728579', '#b7775b', '#ddc392', '#87959a', '#8d7867', '#caa583', '#576c67'];
const wood = '#a87951';
const brass = '#b39661';

function seatLayout(capacity: number): SeatLocation[] {
  if (capacity === 1) return [soloSeat];
  if (capacity === 2) return duoSeats;
  if (capacity === 6) return groupSeats;
  const columns = Math.min(5, capacity);
  const rows = Math.ceil(capacity / columns);
  return Array.from({ length: capacity }, (_, i) => ({
    seatNo: i + 1,
    position: [(i % columns - (columns - 1) / 2) * 2.16, 0, (Math.floor(i / columns) - (rows - 1) / 2) * 3.15 + 0.75] as Vec,
    rotation: -0.07,
  }));
}

function Box({ size, position = [0, 0, 0], color = wood, rotation, shadow = true }: { size: Vec; position?: Vec; color?: string; rotation?: Vec; shadow?: boolean }) {
  return <mesh position={position} rotation={rotation} castShadow={shadow} receiveShadow>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} roughness={0.85} />
  </mesh>;
}

function SoftBox({ size, position = [0, 0, 0], color, rotation }: { size: Vec; position?: Vec; color: string; rotation?: Vec }) {
  const geometry = useMemo(() => {
    const [w, h, d] = size;
    const r = Math.min(0.11, w / 5, h / 4, d / 4);
    const shape = new THREE.Shape();
    const x = -w / 2, y = -h / 2;
    shape.moveTo(x + r, y);
    shape.lineTo(x + w - r, y);
    shape.quadraticCurveTo(x + w, y, x + w, y + r);
    shape.lineTo(x + w, y + h - r);
    shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    shape.lineTo(x + r, y + h);
    shape.quadraticCurveTo(x, y + h, x, y + h - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    const bevel = Math.min(0.035, d / 5);
    const result = new THREE.ExtrudeGeometry(shape, { depth: d - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 4, steps: 1 });
    result.translate(0, 0, -d / 2 + bevel);
    return result;
  }, [size[0], size[1], size[2]]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} position={position} rotation={rotation} castShadow receiveShadow><meshStandardMaterial color={color} roughness={0.95} /></mesh>;
}

function Ball({ position = [0, 0, 0], scale = [1, 1, 1], color, rotation }: { position?: Vec; scale?: Vec; color: string; rotation?: Vec }) {
  return <mesh position={position} scale={scale} rotation={rotation} castShadow receiveShadow><sphereGeometry args={[1, 18, 14]} /><meshStandardMaterial color={color} roughness={0.93} /></mesh>;
}

function Cylinder({ position = [0, 0, 0], radius, height, color, topRadius, rotation, segments = 20 }: { position?: Vec; radius: number; topRadius?: number; height: number; color: string; rotation?: Vec; segments?: number }) {
  return <mesh position={position} rotation={rotation} castShadow receiveShadow><cylinderGeometry args={[topRadius ?? radius, radius, height, segments]} /><meshStandardMaterial color={color} roughness={0.8} /></mesh>;
}

function Books({ count = 8, row = 0 }: { count?: number; row?: number }) {
  return <group>{Array.from({ length: count }, (_, i) => {
    const h = 0.4 + ((i * 7 + row * 3) % 5) * 0.047;
    const x = -0.81 + i * 0.21;
    return <group key={i} position={[x, h / 2, 0]} rotation={[0, 0, i === count - 1 ? -0.15 : 0]}>
      <Box size={[0.16, h, 0.32]} color={bookColors[(i + row * 2) % bookColors.length]} />
      <Box size={[0.125, 0.008, 0.006]} position={[0, h * 0.28, 0.165]} color="#e4d4b1" shadow={false} />
      <Box size={[0.11, 0.006, 0.006]} position={[0, -h * 0.27, 0.165]} color="#dcc79c" shadow={false} />
    </group>;
  })}</group>;
}

function Bookcase({ position, rotation = 0, wide = false }: { position: Vec; rotation?: number; wide?: boolean }) {
  return <group position={position} rotation={[0, rotation, 0]} scale={wide ? [1.2, 1, 1] : [1, 1, 1]}>
    <Box size={[2.1, 2.75, 0.12]} position={[0, 1.5, -0.23]} color="#8b6245" />
    <Box size={[0.12, 2.82, 0.6]} position={[-1.05, 1.49, 0]} color="#a57c55" />
    <Box size={[0.12, 2.82, 0.6]} position={[1.05, 1.49, 0]} color="#a57c55" />
    {[0.22, 0.91, 1.6, 2.29, 2.91].map((y, i) => <group key={i}>
      <Box size={[2.22, 0.115, 0.64]} position={[0, y, 0]} color="#b38961" />
      {i < 4 && <group position={[0, y + 0.055, 0.04]}><Books count={i === 2 ? 6 : 8} row={i} /></group>}
    </group>)}
    {[-0.83, 0.83].map(x => <Box key={x} size={[0.16, 0.16, 0.38]} position={[x, 0.075, 0]} color="#805c41" />)}
  </group>;
}

function Plant({ position, scale = 1, lowPower }: { position: Vec; scale?: number; lowPower: boolean }) {
  const leaves = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (leaves.current && !lowPower) leaves.current.rotation.z = Math.sin(clock.elapsedTime * 0.45 + position[0]) * 0.013;
  });
  return <group position={position} scale={scale}>
    <Cylinder radius={0.26} topRadius={0.35} height={0.45} position={[0, 0.24, 0]} color="#b87958" />
    <Cylinder radius={0.355} height={0.06} position={[0, 0.48, 0]} color="#c58c64" />
    <Cylinder radius={0.29} height={0.015} position={[0, 0.518, 0]} color="#6b5743" />
    <group ref={leaves} position={[0, 0.5, 0]}>
      <Cylinder radius={0.025} height={1.1} position={[0, 0.55, 0]} color="#64764e" segments={8} />
      {Array.from({ length: 9 }, (_, i) => {
        const a = i * 2.4;
        const h = 0.32 + i * 0.078;
        return <group key={i} position={[0, h, 0]} rotation={[0, a, (i % 2 ? 1 : -1) * 0.32]}>
          <Cylinder radius={0.012} height={0.36} position={[0.11, 0.04, 0]} color="#728555" rotation={[0, 0, -0.9]} segments={6} />
          <Ball position={[0.24, 0.16, 0]} scale={[0.18, 0.3, 0.065]} rotation={[0, 0, -0.65]} color={i % 3 ? '#87986a' : '#a2aa79'} />
        </group>;
      })}
    </group>
  </group>;
}

function Lamp({ position, standing = false, lit = true }: { position: Vec; standing?: boolean; lit?: boolean }) {
  const h = standing ? 2.58 : 0.74;
  return <group position={position}>
    <Cylinder radius={standing ? 0.28 : 0.19} height={0.06} position={[0, 0.05, 0]} color={brass} />
    <Cylinder radius={0.026} height={h - 0.25} position={[0, (h - 0.25) / 2, 0]} color={brass} segments={10} />
    <mesh position={[0, h - 0.15, 0]} castShadow><cylinderGeometry args={[standing ? 0.27 : 0.19, standing ? 0.46 : 0.33, standing ? 0.48 : 0.3, 32, 1, true]} /><meshStandardMaterial color="#ecd2a1" side={THREE.DoubleSide} emissive="#eeb570" emissiveIntensity={lit ? 0.24 : 0.05} roughness={1} /></mesh>
    <Cylinder radius={standing ? 0.43 : 0.3} height={0.025} position={[0, h - (standing ? 0.37 : 0.3), 0]} color="#eed9af" />
    {lit && <pointLight color="#ffce88" intensity={standing ? 7 : 3} distance={standing ? 4.7 : 3} decay={2} position={[0, h - 0.32, 0]} />}
    <Ball position={[0, h + (standing ? 0.14 : 0.04), 0]} scale={[0.036, 0.055, 0.036]} color={brass} />
  </group>;
}

function SideTable({ position, lamp = false }: { position: Vec; lamp?: boolean }) {
  return <group position={position}>
    <Cylinder radius={0.44} height={0.12} position={[0, 0.68, 0]} color="#b98d63" />
    <Cylinder radius={0.055} height={0.57} position={[0, 0.35, 0]} color="#956e4b" />
    <Cylinder radius={0.32} height={0.065} position={[0, 0.05, 0]} color="#956e4b" />
    {lamp ? <Lamp position={[0, 0.75, 0]} /> : <group position={[-0.04, 0.765, 0]}>
      <Box size={[0.38, 0.055, 0.29]} color="#738678" />
      <Box size={[0.33, 0.036, 0.27]} position={[0.015, 0.05, 0.02]} color="#c18f6a" rotation={[0, 0.12, 0]} />
      <Cylinder radius={0.07} height={0.13} position={[0.18, 0.04, -0.16]} color="#eee2c9" segments={14} />
    </group>}
  </group>;
}

function OpenBook({ pageRef, tint = '#71816b' }: { pageRef: React.RefObject<THREE.Group | null>; tint?: string }) {
  return <group position={[0, 0.97, 0.57]} rotation={[0.37, 0, 0]}>
    {[-1, 1].map(side => <group key={side} rotation={[0, 0, side * 0.11]}>
      <Box size={[0.32, 0.025, 0.38]} position={[side * 0.16, 0, 0]} color={tint} />
      <Box size={[0.30, 0.035, 0.355]} position={[side * 0.16, 0.031, 0]} color="#f8edd6" />
      {[0, 1, 2, 3, 4, 5].map(line => <Box key={line} size={[0.21 - (line % 3) * 0.021, 0.001, 0.009]} position={[side * 0.16, 0.05, -0.125 + line * 0.044]} color="#c2b79d" shadow={false} />)}
    </group>)}
    <group ref={pageRef} position={[0, 0.055, 0]}><Box size={[0.295, 0.005, 0.351]} position={[0.149, 0, 0]} color="#fff4dc" shadow={false} /></group>
  </group>;
}

function Reader({ avatar, seat, lowPower, bookTint }: { avatar: Avatar; seat: Seat; lowPower: boolean; bookTint?: string }) {
  const head = useRef<THREE.Group>(null);
  const page = useRef<THREE.Group>(null);
  const fur = avatar === 'fox' ? '#d89261' : '#a18064';
  const cream = '#f0dfbf';
  const resting = seat.state !== 'reading';
  useFrame(({ clock }) => {
    if (lowPower) return;
    const t = clock.elapsedTime + seat.seatNo * 1.77;
    if (head.current) {
      head.current.rotation.z = Math.sin(t * 0.43) * 0.015 + (resting ? 0.11 : 0);
      head.current.rotation.x = Math.sin(t * 0.36) * 0.012 + (resting ? -0.02 : 0.11);
    }
    if (page.current) {
      const cycle = t % 15;
      page.current.rotation.z = !resting && cycle < 1.4 ? Math.sin(cycle / 1.4 * Math.PI) * 2.9 : 0.11;
    }
  });
  return <group>
    {avatar === 'fox' && <group position={[0.42, 0.52, -0.05]} rotation={[0.2, 0.2, -0.7]}>
      <Ball scale={[0.18, 0.45, 0.19]} color={fur} />
      <Ball position={[0, 0.33, 0]} scale={[0.15, 0.2, 0.16]} color={cream} />
    </group>}
    <Ball position={[0, 0.94, 0.04]} scale={[0.35, 0.43, 0.25]} color={avatar === 'fox' ? '#d5c7aa' : '#bbbd9b'} />
    {[-1, 1].map(side => <group key={side}>
      <SoftBox size={[0.23, 0.38, 0.3]} position={[side * 0.2, 0.56, 0.25]} color="#6e796a" rotation={[-0.19, 0, 0]} />
      <Ball position={[side * 0.21, 0.38, 0.34]} scale={[0.14, 0.10, 0.21]} color="#85765f" />
      <Ball position={[side * 0.3, 0.95, 0.37]} scale={[0.12, 0.24, 0.13]} color={avatar === 'fox' ? '#d5c7aa' : '#bbbd9b'} rotation={[-0.9, 0, side * 0.17]} />
      <Ball position={[side * 0.31, 0.99, 0.61]} scale={[0.095, 0.08, 0.10]} color={fur} />
    </group>)}
    <mesh position={[0, 1.26, 0.035]} rotation={[Math.PI / 2, 0, 0]} castShadow><torusGeometry args={[0.255, 0.08, 8, 24]} /><meshStandardMaterial color={avatar === 'fox' ? '#899987' : '#b58c70'} roughness={1} /></mesh>
    <SoftBox size={[0.11, 0.31, 0.07]} position={[0.16, 1.09, 0.29]} color={avatar === 'fox' ? '#899987' : '#b58c70'} rotation={[0.03, 0, -0.11]} />
    <group ref={head} position={[0, 1.63, 0.04]} rotation={[resting ? -0.02 : 0.11, 0, resting ? 0.11 : 0]}>
      <Ball scale={[0.44, 0.42, 0.36]} color={fur} />
      {[-1, 1].map(side => <group key={side}>
        {avatar === 'fox' ? <group position={[side * 0.29, 0.34, -0.04]} rotation={[0, 0, side * -0.23]}>
          <mesh castShadow><coneGeometry args={[0.18, 0.48, 3]} /><meshStandardMaterial color={fur} roughness={1} /></mesh>
          <mesh position={[0, 0.03, 0.04]} scale={[0.6, 0.68, 0.6]}><coneGeometry args={[0.18, 0.45, 3]} /><meshStandardMaterial color="#eed9ba" roughness={1} /></mesh>
        </group> : <group position={[side * 0.32, 0.29, -0.06]}>
          <Ball scale={[0.16, 0.17, 0.095]} color={fur} />
          <Ball position={[0, 0, 0.075]} scale={[0.095, 0.105, 0.022]} color="#d6b394" />
        </group>}
        <Ball position={[side * 0.17, -0.15, 0.29]} scale={[0.23, 0.15, 0.10]} color={cream} />
        <Ball position={[side * 0.14, 0.014, 0.344]} scale={[0.048, resting ? 0.012 : 0.024, 0.017]} rotation={[0, 0, side * (resting ? 0.12 : -0.14)]} color="#534739" />
        <Ball position={[side * 0.25, -0.048, 0.326]} scale={[0.052, 0.019, 0.012]} color="#c57f65" />
      </group>)}
      <Ball position={[0, -0.092, 0.39]} scale={[0.058, 0.034, 0.037]} color="#59473a" />
      <Ball position={[0, -0.183, 0.369]} scale={[0.025, 0.009, 0.011]} color="#775d47" />
    </group>
    <OpenBook pageRef={page} tint={bookTint} />
  </group>;
}

function Chair({ location, seat, onSeat, currentUserId, lowPower, currentUserBookTint }: { location: SeatLocation; seat?: Seat; onSeat: (n: number) => void; currentUserId?: string; lowPower: boolean; currentUserBookTint?: string }) {
  const [hover, setHover] = useState(false);
  const mine = !!seat && seat.userId === currentUserId;
  const upholstery = mine ? '#91a186' : location.seatNo % 3 === 2 ? '#87989a' : '#91a07c';
  const handleOver = (event: ThreeEvent<PointerEvent>) => { event.stopPropagation(); if (!seat) setHover(true); };
  return <group position={location.position} rotation={[0, location.rotation, 0]} onPointerOver={handleOver} onPointerOut={() => setHover(false)} onClick={(event) => { event.stopPropagation(); if (!seat && event.delta<4) onSeat(location.seatNo); }}>
    {mine && <mesh position={[0, 0.022, 0.03]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.71, 0.755, 48]} /><meshBasicMaterial color="#718666" transparent opacity={0.48} side={THREE.DoubleSide} /></mesh>}
    {[-0.43, 0.43].flatMap(x => [-0.29, 0.31].map(z => <Box key={`${x}:${z}`} size={[0.075, 0.43, 0.08]} position={[x, 0.245, z]} color="#8b6647" rotation={[0, 0, x > 0 ? -0.1 : 0.1]} />))}
    <SoftBox size={[1.02, 0.17, 0.88]} position={[0, 0.5, 0.03]} color="#778368" />
    <SoftBox size={[0.93, 0.22, 0.82]} position={[0, 0.665, 0.07]} color={hover ? '#a6b390' : upholstery} />
    <SoftBox size={[0.98, 1.02, 0.19]} position={[0, 1.11, -0.36]} color={upholstery} rotation={[-0.12, 0, 0]} />
    <SoftBox size={[0.77, 0.77, 0.095]} position={[0, 1.1, -0.224]} color={hover ? '#a9b692' : upholstery} rotation={[-0.12, 0, 0]} />
    {[-1, 1].map(side => <SoftBox key={side} size={[0.21, 0.38, 0.86]} position={[side * 0.56, 0.79, 0.01]} color={upholstery} />)}
    {seat ? <Reader avatar={seat.avatar} seat={seat} lowPower={lowPower} bookTint={mine ? currentUserBookTint : undefined} /> : <group position={[0.08, 0.795, 0.09]} rotation={[0, 0.21, 0]}>
      <Box size={[0.32, 0.045, 0.42]} color="#ae8d64" />
      <Box size={[0.29, 0.028, 0.39]} position={[0, 0.019, 0]} color="#f3e6ce" />
      <Box size={[0.32, 0.015, 0.42]} position={[0, 0.04, 0]} color="#b48b61" />
    </group>}
  </group>;
}

function WindowView({ position, large }: { position: Vec; large: boolean }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    const sky = ctx.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, '#c79aa0'); sky.addColorStop(0.6, '#f1c8a4'); sky.addColorStop(1, '#f6ddac');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = '#fff0bc'; ctx.beginPath(); ctx.arc(345, 210, 48, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff2d5'; ctx.globalAlpha = 0.22;
    [[80, 110, 120], [330, 92, 135], [210, 295, 160]].forEach(([x, y, w]) => { ctx.beginPath(); ctx.ellipse(x, y, w, 13, -0.05, 0, Math.PI * 2); ctx.fill(); });
    ctx.globalAlpha = 1;
    ['#b1afa0', '#8f9b8a', '#758774'].forEach((color, layer) => {
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, 362 + layer * 39);
      ctx.bezierCurveTo(100, 300 + layer * 32, 130, 445, 275, 351 + layer * 31);
      ctx.bezierCurveTo(370, 303 + layer * 35, 450, 400 + layer * 33, 512, 346 + layer * 30);
      ctx.lineTo(512, 512); ctx.lineTo(0, 512); ctx.fill();
    });
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }, []);
  useEffect(() => () => texture.dispose(), [texture]);
  const w = large ? 2.9 : 2.25, h = 2.2;
  return <group position={position}>
    <Box size={[w + 0.26, h + 0.26, 0.12]} color="#c0a584" />
    <mesh position={[0, 0, 0.068]}><planeGeometry args={[w, h]} /><meshBasicMaterial map={texture} toneMapped={false} /></mesh>
    {[-w / 2, 0, w / 2].map(x => <Box key={x} size={[0.075, h + 0.04, 0.09]} position={[x, 0, 0.12]} color="#e7d5b4" />)}
    {[-h / 2, 0, h / 2].map(y => <Box key={y} size={[w + 0.08, 0.075, 0.09]} position={[0, y, 0.12]} color="#e7d5b4" />)}
    <Box size={[w + 0.5, 0.09, 0.39]} position={[0, -h / 2 - 0.07, 0.14]} color="#d5b791" />
    <Box size={[0.3, h + 0.5, 0.2]} position={[-w / 2 - 0.26, -0.05, 0.1]} color="#d2c4a6" />
    <Box size={[0.3, h + 0.5, 0.2]} position={[w / 2 + 0.26, -0.05, 0.1]} color="#d2c4a6" />
  </group>;
}

function WallArt({ position }: { position: Vec }) {
  return <group position={position}>
    <Box size={[0.99, 1.19, 0.075]} color="#9b7755" />
    <Box size={[0.83, 1.03, 0.028]} position={[0, 0, 0.051]} color="#efe3c9" />
    <Box size={[0.018, 0.67, 0.02]} position={[0, -0.02, 0.074]} color="#8b9875" rotation={[0, 0, -0.13]} />
    {Array.from({ length: 6 }, (_, i) => <Ball key={i} position={[(i % 2 ? -1 : 1) * 0.075, -0.22 + i * 0.095, 0.084]} scale={[0.11, 0.041, 0.01]} rotation={[0, 0, (i % 2 ? 1 : -1) * 0.55]} color={i % 2 ? '#9eaa88' : '#b2ae86'} />)}
  </group>;
}

function RoomArchitecture({ solo, lowPower }: { solo: boolean; lowPower: boolean }) {
  const w = solo ? 7.35 : 12.3, d = solo ? 6.7 : 9.7, h = 4.35;
  return <group>
    <SoftBox size={[w + 0.16, 0.26, d + 0.16]} position={[0, -0.19, 0]} color="#a67e55" />
    {Array.from({ length: solo ? 14 : 23 }, (_, col) => {
      const columns = solo ? 14 : 23, pw = w / columns;
      return Array.from({ length: 3 }, (_, row) => <group key={`${col}-${row}`}>
        <Box size={[pw - 0.012, 0.06, d / 3 - 0.012]} position={[-w / 2 + pw * (col + 0.5), -0.027, -d / 2 + d / 3 * (row + 0.5)]} color={['#b88d62', '#bd956d', '#b68a5f', '#c0986d', '#b58b62'][(col * 3 + row) % 5]} shadow={false} />
        {[0, 1].map(line => <Box key={line} size={[0.006, 0.001, 0.55 + ((col + row) % 3) * 0.25]} position={[-w / 2 + pw * (col + 0.27 + line * 0.38), 0.004, -d / 2 + d / 3 * (row + 0.5) + (line - 0.5) * 0.47]} color="#ad835b" shadow={false} />)}
      </group>);
    })}
    <Box size={[w + 0.15, h, 0.14]} position={[0, h / 2, -d / 2]} color="#ebddc3" shadow={false} />
    <Box size={[0.14, h, d + 0.08]} position={[-w / 2, h / 2, 0]} color="#dfceb2" shadow={false} />
    <Box size={[w + 0.18, 0.075, 0.18]} position={[0, h + 0.025, -d / 2]} color="#ead8ba" />
    <Box size={[0.18, 0.075, d]} position={[-w / 2, h + 0.025, 0]} color="#d9c7a8" />
    <Box size={[w, 0.17, 0.07]} position={[0, 0.085, -d / 2 + 0.08]} color="#c4a881" />
    <Box size={[0.07, 0.17, d]} position={[-w / 2 + 0.08, 0.085, 0]} color="#c4a881" />
    <group position={[0.3, 0.022, 0.8]} scale={solo ? [1.22, 1, 1] : [2.95, 1, 1.65]}>
      <Cylinder radius={1.73} height={0.028} color="#c4b08a" segments={80} />
      <Cylinder radius={1.66} height={0.029} position={[0, 0.003, 0]} color="#dbca9e" segments={80} />
      <Cylinder radius={1.58} height={0.03} position={[0, 0.005, 0]} color="#cdb995" segments={80} />
      <Cylinder radius={1.55} height={0.031} position={[0, 0.007, 0]} color="#d4c19b" segments={80} />
    </group>
    <WindowView position={[solo ? 1.59 : 2.85, 2.73, -d / 2 + 0.11]} large={!solo} />
    <WallArt position={[solo ? -1.04 : -0.5, 2.98, -d / 2 + 0.11]} />
    <Bookcase position={[-w / 2 + 0.5, 0, solo ? -0.86 : -2.6]} rotation={Math.PI / 2} />
    {!solo && <Bookcase position={[-w / 2 + 0.5, 0, 0.04]} rotation={Math.PI / 2} />}
    <Plant position={[-w / 2 + 0.51, 3, solo ? -1.44 : -3.2]} scale={0.35} lowPower={lowPower} />
    <Plant position={[w / 2 - 0.83, 0, -d / 2 + 0.86]} scale={solo ? 0.94 : 1.11} lowPower={lowPower} />
    <Plant position={[-w / 2 + 0.9, 0, d / 2 - 0.88]} scale={0.7} lowPower={lowPower} />
    <Lamp position={[solo ? -0.46 : -1.7, 0, -d / 2 + 0.71]} standing />
    {solo ? <><SideTable position={[-0.88, 0, 1.02]} /><SideTable position={[2.03, 0, 0.43]} lamp /><group position={[1.83, 0.08, 1.59]} rotation={[0, -0.2, 0]}>
      {[0, 1, 2, 3].map(i => <group key={i} position={[i % 2 ? 0.06 : 0, i * 0.09, 0]} rotation={[0, i % 2 ? 0.08 : -0.1, 0]}><Box size={[0.55, 0.08, 0.42]} color={bookColors[i]} /><Box size={[0.48, 0.055, 0.424]} color="#ead8b7" /></group>)}
    </group></> : <>
      <SideTable position={[-3.25, 0, 0.68]} lamp /><SideTable position={[1.12, 0, 0.68]} lamp />
      <SideTable position={[5.19, 0, 0.66]} />
      <Plant position={[4.7, 0, 3.8]} scale={0.74} lowPower={lowPower} />
    </>}
    <mesh position={[0.1, 0.009, -d / 2 + 1.44]} rotation={[-Math.PI / 2, 0, -0.4]}><planeGeometry args={[solo ? 2.1 : 3.2, solo ? 2.9 : 3.4]} /><meshBasicMaterial color="#ffe7b3" transparent opacity={0.13} depthWrite={false} /></mesh>
  </group>;
}

function SceneLifecycle({ lowPower, visible, locations, seats, onProject, onContextLoss, capacity }: { lowPower: boolean; visible:boolean; locations: SeatLocation[]; seats: Seat[]; onProject: (p: SeatProjection[]) => void; onContextLoss: () => void; capacity: number }) {
  const { camera, size, invalidate, gl } = useThree();
  const project=useRef(()=>{});
  useLayoutEffect(()=>{
    const ortho=camera as THREE.OrthographicCamera;
    const solo=capacity===1;
    project.current=()=>{
      onProject(locations.map(l => {
        const occupant=seats.find(s=>s.seatNo===l.seatNo),occupied=!!occupant;
        const height=(l.labelHeight!==undefined?l.labelHeight-(occupied?0:.38):solo?(occupied?3.0:2.3):occupied?2.47:1.84)+(occupant?.avatar==='rabbit'?.48:0);
        const offset=occupied?(l.readerX||0)*(l.scale||1):0;
        const p = new THREE.Vector3(l.position[0]+Math.cos(l.rotation)*offset, height, l.position[2]-Math.sin(l.rotation)*offset+(occupied ? 0.02 : -0.12)).project(ortho);
        return { seatNo: l.seatNo, x: (p.x + 1) * 50, y: (1 - p.y) * 50 };
      }));
      invalidate();
    };
    project.current();
  },[camera,locations,seats,onProject,invalidate,capacity]);
  useLayoutEffect(()=>{
    const ortho=camera as THREE.OrthographicCamera;
    const shared=capacity===2||capacity===6;
    gl.toneMappingExposure=capacity===1||shared?1.04:1.12;
    const span=capacity===1?[10.6,8.9]:capacity===2?[12.2,9.7]:capacity===6?[14.2,11]:[17,12.9];
    const fit=Math.min(size.width/span[0],size.height/span[1]);
    if(!fit)return;
    const controls=new OrbitControls(ortho,gl.domElement);
    controls.enablePan=false;
    controls.minZoom=fit*.76;
    controls.maxZoom=fit*3.25;
    controls.minPolarAngle=.53;
    controls.maxPolarAngle=1.37;
    controls.minAzimuthAngle=.04;
    controls.maxAzimuthAngle=Math.PI/2-.04;
    controls.target.set(capacity===1||shared?0:-.2,shared?1.85:1.6,0);
    ortho.zoom=fit;
    ortho.position.set(12,10.5,14);
    ortho.updateProjectionMatrix();
    controls.update();
    controls.saveState();
    const update=()=>{ortho.updateMatrixWorld();project.current()};
    const reset=()=>controls.reset();
    controls.addEventListener('change',update);
    gl.domElement.addEventListener('dblclick',reset);
    update();
    return ()=>{
      controls.removeEventListener('change',update);
      gl.domElement.removeEventListener('dblclick',reset);
      controls.dispose();
    };
  },[camera,gl,size.width,size.height,capacity]);

  useEffect(() => {
    const lost = (event: Event) => { event.preventDefault(); onContextLoss(); };
    gl.domElement.addEventListener('webglcontextlost', lost);
    return () => gl.domElement.removeEventListener('webglcontextlost', lost);
  }, [gl, onContextLoss]);

  useEffect(() => {
    if (lowPower || !visible) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: ReturnType<typeof setInterval> | undefined;
    const sync = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      if (!document.hidden && !media.matches) timer = setInterval(invalidate, Math.ceil(1000 / 30));
      invalidate();
    };
    sync();
    document.addEventListener('visibilitychange', sync); media.addEventListener('change', sync);
    return () => { if (timer !== undefined) clearInterval(timer); document.removeEventListener('visibilitychange', sync); media.removeEventListener('change', sync); };
  }, [invalidate, lowPower, visible]);
  return null;
}

class SceneBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export default function RoomScene(props: RoomSceneProps & {preview?:boolean}) {
  const { seats, capacity, onSeat, lowPower, currentUserId, currentUserBookTint } = props;
  const locations = useMemo(() => seatLayout(capacity), [capacity]);
  const [projections, setProjections] = useState<SeatProjection[]>([]);
  const [contextLost, setContextLost] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const visible = useIntersectionActive(viewport);
  const [labelPositions, setLabelPositions] = useState<SeatProjection[]>([]);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || contextLost || !projections.length) return;
    const arrange = () => {
      const { width, height } = element.getBoundingClientRect();
      if (!width || !height) return;
      const labels = projections.map(anchor => {
        const button = element.querySelector<HTMLButtonElement>(`[data-seat-number="${anchor.seatNo}"]`);
        const bounds = button?.getBoundingClientRect();
        return { anchor, width: bounds?.width || 32, height: bounds?.height || 24 };
      }).sort((a, b) => b.anchor.y - a.anchor.y);
      const placed: { left: number; right: number; top: number; bottom: number }[] = [];
      const next = labels.map(label => {
        const x = Math.max(label.width / 2 + 4, Math.min(width - label.width / 2 - 4, label.anchor.x * width / 100));
        const left = x - label.width / 2, right = x + label.width / 2;
        let bottom = label.anchor.y * height / 100;
        // Start with the lowest labels. Lift any collision above its neighbour,
        // so a name is never pushed down onto the reader's face.
        for (let pass = 0; pass < placed.length; pass++) {
          const blockers = placed.filter(box => right + 2 > box.left && left - 2 < box.right
            && bottom + 4 > box.top && bottom - label.height - 4 < box.bottom);
          if (!blockers.length) break;
          bottom = Math.min(...blockers.map(box => box.top - 4));
        }
        placed.push({ left, right, top: bottom - label.height, bottom });
        return { seatNo: label.anchor.seatNo, x: x / width * 100, y: bottom / height * 100 };
      });
      setLabelPositions(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    arrange();
    const observer = new ResizeObserver(arrange);
    observer.observe(element);
    element.querySelectorAll('[data-seat-number]').forEach(button => observer.observe(button));
    return () => observer.disconnect();
  }, [projections, seats, contextLost]);
  const onProject = useCallback((positions: SeatProjection[]) => setProjections(positions), []);
  const onContextLoss = useCallback(() => setContextLost(true), []);
  const fallback = props.preview ? <RoomPoster capacity={capacity} loading="eager"/> : <RoomFallback {...props} />;
  if (contextLost) return fallback;
  return <SceneBoundary fallback={fallback}>
    <div className="mekuru-room-scene" data-capacity={capacity} data-testid="reading-room-scene" aria-label={capacity === 1 ? '独自阅读的温暖书房' : '安静的共同阅读书房'}>
      <div className="mekuru-room-viewport" ref={viewport}>
      <Canvas
        className="mekuru-room-canvas"
        orthographic camera={{ position: [12, 10.5, 14], zoom: 45, near: 0.1, far: 80 }}
        frameloop="demand" dpr={lowPower ? 1 : [1, 1.5]} shadows={lowPower ? false : { enabled: true, type: THREE.PCFShadowMap }}
        gl={{ antialias: !lowPower, alpha: true, powerPreference: lowPower ? 'low-power' : 'default' }}
        onCreated={({ gl }) => { gl.setClearColor('#000000', 0); gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = capacity === 1 ? 1.04 : 1.12; gl.shadowMap.type = THREE.PCFShadowMap; }}
      >
        <SceneLifecycle lowPower={lowPower} visible={visible} locations={locations} seats={seats} onProject={onProject} onContextLoss={onContextLoss} capacity={capacity} />
        {capacity === 1||capacity === 2||capacity === 6 ? <>
          <ambientLight intensity={0.5} color="#fff0d7" />
          <hemisphereLight intensity={0.7} color="#fff0d4" groundColor="#a78e73" />
          <directionalLight position={[1.5, 6, -2.1]} intensity={3.4} color="#ffe0a3" castShadow={!lowPower} shadow-mapSize-width={2048} shadow-mapSize-height={2048} shadow-camera-left={-6} shadow-camera-right={6} shadow-camera-top={6} shadow-camera-bottom={-6} shadow-camera-near={0.5} shadow-camera-far={25} shadow-bias={-0.0006} shadow-normalBias={0.025} shadow-radius={12} />
          <directionalLight position={[3, 4, 6]} intensity={1.0} color="#fbe5c1" />
          {capacity===1?<SoloSunroom seat={seats.find(s => s.seatNo === 1)} onSeat={onSeat} currentUserId={currentUserId} currentUserBookTint={currentUserBookTint} lowPower={lowPower} />:<SharedSunroom key={capacity} capacity={capacity} seats={seats} onSeat={onSeat} currentUserId={currentUserId} currentUserBookTint={currentUserBookTint} lowPower={lowPower}/>}
          <SunroomEffects lowPower={lowPower} />
        </> : <>
          <ambientLight intensity={1.05} color="#fff0d7" />
          <hemisphereLight intensity={1.1} color="#ffefd6" groundColor="#9b8569" />
          <directionalLight position={[3, 8, 4]} intensity={2.5} color="#ffe7bd" castShadow={!lowPower} shadow-mapSize-width={1024} shadow-mapSize-height={1024} shadow-camera-left={-9} shadow-camera-right={9} shadow-camera-top={8} shadow-camera-bottom={-8} shadow-camera-near={0.5} shadow-camera-far={30} shadow-bias={-0.0007} shadow-normalBias={0.035} shadow-radius={3} />
          <directionalLight position={[-5, 4, 6]} intensity={0.5} color="#d9e4d3" />
          <RoomArchitecture solo={false} lowPower={lowPower} />
          {locations.map(location => <Chair key={location.seatNo} location={location} seat={seats.find(s => s.seatNo === location.seatNo)} onSeat={onSeat} currentUserId={currentUserId} currentUserBookTint={currentUserBookTint} lowPower={lowPower} />)}
        </>}
      </Canvas>
      {!props.preview&&<div role="group" aria-label="阅读座位">
        {locations.map((location, i) => {
          const projected = labelPositions.find(p => p.seatNo === location.seatNo) || projections.find(p => p.seatNo === location.seatNo);
          return <SeatButton key={location.seatNo} seatNo={location.seatNo} seat={seats.find(s => s.seatNo === location.seatNo)} onSeat={onSeat} currentUserId={currentUserId} style={{ left: `${projected?.x ?? (50 + (i - (locations.length - 1) / 2) * 4)}%`, top: `${projected?.y ?? 72}%` }} />;
        })}
      </div>}
      </div>
      <p className="mekuru-scene-instruction">拖动旋转 · 滚轮或双指缩放 · 双击复位{!props.preview&&" · 点击空位入座"}</p>
    </div>
  </SceneBoundary>;
}
