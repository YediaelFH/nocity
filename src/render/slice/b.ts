/**
 * Approach B — curated licensed assets for the café-frontage slice.
 *
 * The props and architecture are CC0 GLBs from Poly Pizza (Quaternius, Kay
 * Lousberg, Kenney) loaded through the PlayCanvas container handler. The café
 * shell is the only procedurally built part; it supplies the openings the
 * brief requires. Sources, licences, and sizes are in
 * `/tmp/opencode/visual-reset/feasibility-b-attribution.md`.
 *
 * Preview mode (`?preview=assets`) keeps the fixed slice camera and lighting but
 * replaces the café with the asset line-up used for the review contact sheet.
 */
import {
  BLEND_NORMAL,
  BoundingBox,
  CULLFACE_NONE,
  Color,
  Entity,
  Mesh,
  MeshInstance,
  PRIMITIVE_TRIANGLES,
  StandardMaterial,
  Vec3,
} from 'playcanvas';
import type { GraphicsDevice, Texture } from 'playcanvas';
import { mulberry32 } from '../../core/prng';
import { canvasTexture, asphalt, plaster as plasterCanvas } from '../pixelTextures';
import { Stage } from '../stage';
import { SLICE_ASSETS, loadSliceAsset, placeOnGround } from './bAssets';
import type { SliceAssetKey } from './bAssets';

type Light = 'neutral' | 'warm';
type Rgb = readonly [number, number, number];

export interface SliceHandle {
  ready: Promise<void>;
  dispose(): void;
  deviceType: string;
}

const EYE = new Vec3(10.5, 5.2, 15.5);
const TARGET = new Vec3(0, 2.4, 0);

// ---------------------------------------------------------------------------
// Small mesh and material helpers
// ---------------------------------------------------------------------------

interface Buffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

function emptyBuffers(): Buffers {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

const FACES: { normal: [number, number, number]; axis: number; sign: number; u: number; v: number }[] = [
  { normal: [1, 0, 0], axis: 0, sign: 1, u: 2, v: 1 },
  { normal: [-1, 0, 0], axis: 0, sign: -1, u: 2, v: 1 },
  { normal: [0, 1, 0], axis: 1, sign: 1, u: 0, v: 2 },
  { normal: [0, -1, 0], axis: 1, sign: -1, u: 0, v: 2 },
  { normal: [0, 0, 1], axis: 2, sign: 1, u: 0, v: 1 },
  { normal: [0, 0, -1], axis: 2, sign: -1, u: 0, v: 1 },
];

/** Add an axis-aligned box with world-unit UVs (one texture repeat per unit). */
function addBox(b: Buffers, cx: number, cy: number, cz: number, w: number, h: number, d: number): void {
  const center = [cx, cy, cz];
  const half = [w / 2, h / 2, d / 2];
  for (const face of FACES) {
    const base = b.positions.length / 3;
    const corners: [number, number][] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    for (const [cu, cv] of corners) {
      const p = [0, 0, 0];
      p[face.axis] = center[face.axis]! + face.sign * half[face.axis]!;
      p[face.u] = center[face.u]! + cu * half[face.u]!;
      p[face.v] = center[face.v]! + cv * half[face.v]!;
      b.positions.push(p[0]!, p[1]!, p[2]!);
      b.normals.push(...face.normal);
      b.uvs.push(p[face.u]!, p[face.v]!);
    }
    const cross = (face.u + 1) % 3 === face.v ? 1 : -1;
    if (cross * face.sign > 0) b.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else b.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
}

function buildMesh(device: GraphicsDevice, b: Buffers): Mesh {
  const mesh = new Mesh(device);
  mesh.setPositions(b.positions);
  mesh.setNormals(b.normals);
  mesh.setUvs(0, b.uvs);
  mesh.setIndices(b.indices);
  mesh.update(PRIMITIVE_TRIANGLES);
  return mesh;
}

function renderEntity(name: string, device: GraphicsDevice, b: Buffers, material: StandardMaterial): Entity {
  const entity = new Entity(name);
  entity.addComponent('render', { meshInstances: [new MeshInstance(buildMesh(device, b), material)] });
  return entity;
}

interface MaterialOptions {
  gloss?: number;
  metalness?: number;
  map?: Texture;
  opacity?: number;
  doubleSided?: boolean;
  emissive?: Rgb;
  emissiveIntensity?: number;
  unlit?: boolean;
}

function material(color: Rgb, options: MaterialOptions = {}): StandardMaterial {
  const m = new StandardMaterial();
  m.diffuse = new Color(color[0], color[1], color[2]);
  m.gloss = options.gloss ?? 0.2;
  m.useMetalness = options.metalness !== undefined;
  m.metalness = options.metalness ?? 0;
  if (options.map) m.diffuseMap = options.map;
  if (options.opacity !== undefined) {
    m.opacity = options.opacity;
    m.blendType = BLEND_NORMAL;
    m.depthWrite = false;
  }
  if (options.doubleSided) m.cull = CULLFACE_NONE;
  if (options.emissive) {
    m.emissive = new Color(options.emissive[0], options.emissive[1], options.emissive[2]);
    m.emissiveIntensity = options.emissiveIntensity ?? 1;
  }
  if (options.unlit) {
    m.useLighting = false;
    m.diffuse = new Color(0, 0, 0);
    m.emissive = new Color(1, 1, 1);
    m.emissiveIntensity = options.emissiveIntensity ?? 1;
  }
  m.update();
  return m;
}

/** Ground quad with world-space UVs. */
function ground(
  name: string,
  device: GraphicsDevice,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y: number,
  uvScale: number,
  mat: StandardMaterial,
): Entity {
  const b = emptyBuffers();
  b.positions.push(x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1);
  for (let i = 0; i < 4; i++) b.normals.push(0, 1, 0);
  b.uvs.push(x0 / uvScale, z0 / uvScale, x1 / uvScale, z0 / uvScale, x1 / uvScale, z1 / uvScale, x0 / uvScale, z1 / uvScale);
  b.indices.push(0, 2, 1, 0, 3, 2);
  return renderEntity(name, device, b, mat);
}

/** Vertical +z quad with UV 0..1, for signs and interior cards. */
function frontQuad(name: string, device: GraphicsDevice, cx: number, cy: number, cz: number, w: number, h: number, mat: StandardMaterial): Entity {
  const b = emptyBuffers();
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const y0 = cy - h / 2;
  const y1 = cy + h / 2;
  b.positions.push(x0, y0, cz, x1, y0, cz, x1, y1, cz, x0, y1, cz);
  b.normals.push(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1);
  b.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
  b.indices.push(0, 1, 2, 0, 2, 3);
  return renderEntity(name, device, b, mat);
}

/** Draws the awning top as a sagging cloth and a scalloped valance below it. */
function awning(device: GraphicsDevice, width: number, depth: number, yBack: number, yFront: number, mat: StandardMaterial): Entity {
  const b = emptyBuffers();
  const nx = 28;
  const nz = 5;
  for (let iz = 0; iz <= nz; iz++) {
    for (let ix = 0; ix <= nx; ix++) {
      const u = ix / nx;
      const v = iz / nz;
      const x = (u - 0.5) * width;
      const z = 2.02 + v * depth;
      const y = yBack + (yFront - yBack) * v - Math.sin(Math.PI * u) * 0.1 - Math.sin(Math.PI * v) * 0.03;
      b.positions.push(x, y, z);
      b.uvs.push(u * 4, v * 2);
      const dydu = -Math.cos(Math.PI * u) * 0.1 * Math.PI;
      b.normals.push(-dydu * 0.2, 1, 0.35);
    }
  }
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = iz * (nx + 1) + ix;
      const c = a + nx + 1;
      b.indices.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  // Valance: a vertical strip at the outer edge, scalloped at the bottom.
  const base = b.positions.length / 3;
  for (let i = 0; i <= nx; i++) {
    const u = i / nx;
    const x = (u - 0.5) * width;
    const z = 2.02 + depth;
    const top = yFront - Math.sin(Math.PI) * 0.03;
    const drop = 0.32 + 0.045 * Math.cos(u * Math.PI * 8);
    b.positions.push(x, top, z, x, top - drop, z);
    b.normals.push(0, 0.25, 1, 0, 0.25, 1);
    b.uvs.push(u * 4, 1, u * 4, 0);
  }
  for (let i = 0; i < nx; i++) {
    const a = base + i * 2;
    b.indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  return renderEntity('awning', device, b, mat);
}

/** Roof slope quad from (zNear,yNear) at the front to (zFar,yFar) at the ridge. */
function roofSlope(device: GraphicsDevice, xHalf: number, zNear: number, yNear: number, zFar: number, yFar: number, mat: StandardMaterial): Entity {
  const b = emptyBuffers();
  const zMin = Math.min(zNear, zFar);
  const zMax = Math.max(zNear, zFar);
  const yMin = Math.min(yNear, yFar);
  const yMax = Math.max(yNear, yFar);
  const sign = zNear > zFar ? -1 : 1;
  // Two quads: top surface and underside, 8 cm apart along the normal.
  for (const lift of [0, -0.08]) {
    const p = b.positions.length / 3;
    b.positions.push(
      -xHalf, yMin + lift, zMin,
      xHalf, yMin + lift, zMin,
      xHalf, yMax + lift, zMax,
      -xHalf, yMax + lift, zMax,
    );
    const n = new Vec3(0, 1, sign * ((yMax - yMin) / Math.max(0.001, zMax - zMin))).normalize();
    b.normals.push(n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z, n.x, n.y, n.z);
    b.uvs.push(0, 0, 4, 0, 4, 3, 0, 3);
    b.indices.push(p, p + 2, p + 1, p, p + 3, p + 2);
  }
  return renderEntity('roof', device, b, mat);
}

function textCanvas(text: string, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  // PlayCanvas samples canvas rows bottom-up; draw the sign upside down so the
  // quad shows it upright.
  ctx.translate(0, height);
  ctx.scale(1, -1);
  const g = ctx.createLinearGradient(0, 0, 0, height);
  g.addColorStop(0, '#6d2320');
  g.addColorStop(1, '#4a1515');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#d8bf92';
  ctx.lineWidth = 4;
  ctx.strokeRect(7, 7, width - 14, height - 14);
  ctx.fillStyle = '#f4e6c8';
  ctx.font = `600 ${Math.round(height * 0.52)}px Georgia, "Times New Roman", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = `${Math.round(height * 0.1)}px`;
  ctx.fillText(text, width / 2, height / 2 + 2);
  return canvas;
}

function interiorCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#3a1d10');
  g.addColorStop(0.55, '#8f4a1e');
  g.addColorStop(1, '#d08a3f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 256);
  // Shelves with bottle silhouettes.
  for (const row of [70, 118, 166]) {
    ctx.fillStyle = 'rgba(30, 14, 8, 0.7)';
    ctx.fillRect(20, row, 472, 5);
    for (let i = 0; i < 16; i++) {
      const x = 30 + i * 28 + (i % 3) * 4;
      const h = 14 + ((i * 37) % 20);
      ctx.fillStyle = i % 4 === 0 ? 'rgba(250, 214, 150, 0.5)' : 'rgba(48, 22, 12, 0.65)';
      ctx.fillRect(x, row - h, 6 + (i % 5), h);
    }
  }
  // Three pendant bulbs.
  for (let i = 0; i < 3; i++) {
    const x = 120 + i * 136;
    ctx.fillStyle = 'rgba(255, 217, 148, 0.16)';
    ctx.beginPath();
    ctx.arc(x, 48, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe6ae';
    ctx.beginPath();
    ctx.arc(x, 48, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(25, 12, 8, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 40);
    ctx.stroke();
  }
  return canvas;
}

/** Sidewalk pavers at 0.75 m: eight courses per six-metre texture repeat. */
function pavingCanvas(seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const rng = mulberry32(seed);
  ctx.fillStyle = '#3d3a35';
  ctx.fillRect(0, 0, 512, 512);
  const stone = 64;
  for (let row = 0; row < 8; row++) {
    const offset = row % 2 === 0 ? 0 : stone / 2;
    for (let col = -1; col < 9; col++) {
      const base = 150 + Math.round((rng() - 0.5) * 34);
      const warm = rng() < 0.28 ? 8 : 0;
      ctx.fillStyle = `rgb(${base + warm}, ${base - 2}, ${base - 12})`;
      ctx.fillRect(col * stone + offset + 2, row * stone + 2, stone - 4, stone - 4);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(col * stone + offset + 3, row * stone + 3, stone - 6, 2);
    }
  }
  // Broad damp patches, never per-pixel noise.
  for (let i = 0; i < 7; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const r = 40 + rng() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(20, 18, 16, 0.16)');
    g.addColorStop(1, 'rgba(20, 18, 16, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return canvas;
}

/** A transparent ivy card for the blank side wall. */
function ivyCanvas(seed: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const rng = mulberry32(seed);
  for (let i = 0; i < 420; i++) {
    const cx = 24 + rng() * 208;
    const cy = 30 + rng() * 450;
    const w = 7 + rng() * 12;
    const h = 5 + rng() * 9;
    const angle = rng() * Math.PI;
    const green = 55 + Math.round(rng() * 70);
    ctx.fillStyle = `rgba(${30 + Math.round(green * 0.35)}, ${green}, ${32 + Math.round(green * 0.3)}, 0.95)`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w, h, angle, 0, Math.PI * 2);
    ctx.fill();
  }
  // Stems.
  ctx.strokeStyle = 'rgba(38, 54, 28, 0.9)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    const x = 30 + rng() * 196;
    ctx.beginPath();
    ctx.moveTo(x, 512);
    ctx.bezierCurveTo(x + (rng() - 0.5) * 60, 360, x + (rng() - 0.5) * 80, 160, x + (rng() - 0.5) * 70, 10);
    ctx.stroke();
  }
  return canvas;
}

/** A vertical gradient card so the slice never depends on the stage sky. */
function backdropCanvas(light: Light): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  if (light === 'warm') {
    g.addColorStop(0, '#242a4c');
    g.addColorStop(0.42, '#6a4d72');
    g.addColorStop(0.66, '#bd7567');
    g.addColorStop(0.82, '#e8a676');
    g.addColorStop(1, '#c98a68');
  } else {
    g.addColorStop(0, '#7fa6c4');
    g.addColorStop(0.45, '#b3cbd8');
    g.addColorStop(0.72, '#dbe3dd');
    g.addColorStop(1, '#bdb7a8');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 512);
  return canvas;
}

function backdrop(device: GraphicsDevice, light: Light): Entity {
  const texture = canvasTexture(device, backdropCanvas(light), `slice-backdrop-${light}`, {
    repeat: false,
    smooth: true,
  });
  const mat = material([0, 0, 0], { unlit: true, emissiveIntensity: 1 });
  mat.emissiveMap = texture;
  mat.useFog = false;
  mat.update();
  const entity = frontQuad('backdrop', device, 0, 8, -26, 180, 90, mat);
  for (const render of entity.findComponents('render')) {
    for (const instance of render.meshInstances) instance.castShadow = false;
  }
  return entity;
}

/** Vertical quad facing +x, for the side wall detail. */
function sideQuad(name: string, device: GraphicsDevice, x: number, cy: number, cz: number, w: number, h: number, mat: StandardMaterial): Entity {
  const b = emptyBuffers();
  const y0 = cy - h / 2;
  const y1 = cy + h / 2;
  const z0 = cz - w / 2;
  const z1 = cz + w / 2;
  b.positions.push(x, y0, z0, x, y0, z1, x, y1, z1, x, y1, z0);
  b.normals.push(1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0);
  b.uvs.push(1, 0, 0, 0, 0, 1, 1, 1);
  b.indices.push(0, 1, 2, 0, 2, 3);
  return renderEntity(name, device, b, mat);
}

/** The Quaternius lamp ships near-white; tone it down so it reads as metal. */
function tuneLamp(entity: Entity): void {
  for (const render of entity.findComponents('render')) {
    for (const instance of render.meshInstances) {
      const mat = instance.material as StandardMaterial;
      const name = String(mat.name ?? '').toLowerCase();
      if (name.includes('light')) {
        mat.useLighting = false;
        mat.diffuse = new Color(0, 0, 0);
        mat.emissive = new Color(1, 0.64, 0.34);
        mat.emissiveIntensity = 0.8;
      } else {
        mat.diffuse = new Color(0.12, 0.13, 0.12);
        mat.gloss = 0.34;
        mat.useMetalness = true;
        mat.metalness = 0.5;
      }
      mat.update();
    }
  }
}

// ---------------------------------------------------------------------------
// The café shell
// ---------------------------------------------------------------------------

function buildCafe(root: Entity, device: GraphicsDevice, light: Light): void {
  root.addChild(backdrop(device, light));

  const plasterTexture = canvasTexture(device, plasterCanvas(45), 'slice-plaster', { repeat: true, smooth: true });
  const plaster = material([1.0, 0.93, 0.8], { gloss: 0.12, map: plasterTexture });
  const sidePlaster = material([0.93, 0.86, 0.74], { gloss: 0.12, map: plasterTexture });
  const trim = material([0.94, 0.9, 0.8], { gloss: 0.2 });
  const band = material([0.62, 0.43, 0.3], { gloss: 0.16 });
  const stone = material([0.55, 0.53, 0.49], { gloss: 0.15 });
  const wood = material([0.25, 0.15, 0.09], { gloss: 0.3 });
  const greenWood = material([0.12, 0.2, 0.16], { gloss: 0.35 });
  const bronze = material([0.12, 0.1, 0.08], { gloss: 0.55, metalness: 0.7 });
  const glass = material([0.18, 0.25, 0.27], { gloss: 0.95, metalness: 0.1, opacity: 0.34 });
  const maroon = material([0.4, 0.1, 0.09], { gloss: 0.22, doubleSided: true });
  const slate = material([0.17, 0.18, 0.2], { gloss: 0.25 });
  const brick = material([0.36, 0.2, 0.15], { gloss: 0.1 });

  const pavingTexture = canvasTexture(device, pavingCanvas(41), 'slice-paving', { repeat: true, smooth: true });
  const asphaltTexture = canvasTexture(device, asphalt(42), 'slice-asphalt', { repeat: true, smooth: true });
  // Eight 0.75 m pavers per six-metre repeat: 0.6-1.2 m modules, as asked.
  const pavement = material([1, 1, 1], { gloss: 0.5, map: pavingTexture });
  const road = material([1, 1, 1], { gloss: 0.6, map: asphaltTexture });

  // Ground: sidewalk at 0, street one step down at -0.15.
  root.addChild(ground('sidewalk', device, -13, 1.7, 15, 4.35, 0, 6, pavement));
  root.addChild(ground('street', device, -13, 4.35, 15, 22, -0.15, 4, road));
  const curb = emptyBuffers();
  addBox(curb, 1, -0.075, 4.45, 28, 0.15, 0.22);
  root.addChild(renderEntity('curb', device, curb, stone));

  const wall = emptyBuffers();
  const sideWall = emptyBuffers();
  const dark = emptyBuffers();
  const glow = emptyBuffers();
  const step = emptyBuffers();
  const stoneB = emptyBuffers();
  const trimB = emptyBuffers();
  const bandB = emptyBuffers();
  const woodB = emptyBuffers();
  const glassB = emptyBuffers();
  const bronzeB = emptyBuffers();
  const greenB = emptyBuffers();
  const brickB = emptyBuffers();

  // Ground-floor storefront: piers, header, plinth and a 33 cm reveal.
  addBox(wall, -2.925, 1.6, 1.9, 1.15, 3.2, 0.3);
  addBox(wall, 2.925, 1.6, 1.9, 1.15, 3.2, 0.3);
  addBox(wall, 0, 3.025, 1.9, 4.7, 0.35, 0.3);
  addBox(stoneB, 0, 0.1, 1.92, 7, 0.2, 0.36);
  // Reveal linings run from the back of the glass to the front face.
  addBox(trimB, -2.34, 1.62, 1.88, 0.14, 2.78, 0.4);
  addBox(trimB, 2.34, 1.62, 1.88, 0.14, 2.78, 0.4);
  addBox(trimB, 0, 2.88, 1.88, 4.75, 0.12, 0.4);
  addBox(stoneB, 0, 0.27, 1.88, 4.75, 0.14, 0.4);
  // Projecting pilasters and header frame give the shopfront a thick edge.
  addBox(trimB, -2.5, 1.62, 2.12, 0.22, 2.9, 0.2);
  addBox(trimB, 2.5, 1.62, 2.12, 0.22, 2.9, 0.2);
  addBox(trimB, 0, 3.02, 2.12, 5.22, 0.2, 0.2);
  addBox(bandB, 0, 3.17, 2.06, 7, 0.12, 0.34);

  // Interior card and floor.
  const interiorTexture = canvasTexture(device, interiorCanvas(), 'slice-interior', { repeat: false, smooth: true });
  const interior = material([0, 0, 0], { unlit: true, emissiveIntensity: 0.55 });
  interior.emissiveMap = interiorTexture;
  interior.update();
  root.addChild(frontQuad('interior', device, 0, 1.55, 1.28, 4.55, 2.45, interior));
  addBox(glow, 0, 0.12, 1.55, 4.5, 0.24, 0.4);

  // Glass set 33 cm back from the facade, mullions at the glass plane.
  addBox(glassB, 0, 1.52, 1.72, 4.55, 2.4, 0.04);
  for (const x of [-2.22, -1.6, -0.98, -0.36, 0.26, 0.88, 1.3]) {
    addBox(dark, x, 1.55, 1.78, 0.07, 2.42, 0.08);
  }
  addBox(dark, 0, 2.48, 1.78, 4.55, 0.08, 0.08);
  addBox(dark, 0, 0.36, 1.78, 4.55, 0.08, 0.08);
  // Door also sits inside the reveal, with its own frame.
  addBox(woodB, 1.78, 1.22, 1.77, 0.94, 2.05, 0.08);
  addBox(glassB, 1.78, 1.34, 1.83, 0.7, 1.44, 0.03);
  addBox(trimB, 2.27, 1.24, 1.8, 0.08, 2.12, 0.12);
  addBox(bronzeB, 2.16, 1.0, 1.9, 0.04, 0.16, 0.05);

  // Sign band above the storefront.
  const signMat = material([1, 1, 1], { unlit: true, emissiveIntensity: 1 });
  signMat.emissiveMap = canvasTexture(device, textCanvas('NOCITY CAFÉ', 1024, 128), 'slice-sign', { repeat: false, smooth: true });
  signMat.update();
  root.addChild(frontQuad('sign', device, 0, 3.62, 2.08, 5.4, 0.64, signMat));

  // Upper wall, three recessed windows and a small iron balcony.
  addBox(wall, 0, 3.55, 1.9, 7, 0.7, 0.3);
  addBox(wall, 0, 5.82, 1.9, 7, 0.76, 0.3);
  for (const x of [-3.06, -1.79, 1.79, 3.06]) addBox(wall, x, 4.7, 1.9, 0.68, 2.24, 0.3);
  for (const x of [-2.15, 0, 2.15]) {
    addBox(glassB, x, 4.7, 1.76, 1.22, 1.42, 0.04);
    // Reveal lining: four cheeks from the glass back to the front face.
    addBox(trimB, x - 0.66, 4.7, 1.92, 0.1, 1.5, 0.28);
    addBox(trimB, x + 0.66, 4.7, 1.92, 0.1, 1.5, 0.28);
    addBox(trimB, x, 5.43, 1.92, 1.42, 0.1, 0.28);
    addBox(trimB, x, 3.97, 1.92, 1.42, 0.1, 0.28);
    // Frames and mullions stand proud of the wall, not on it.
    addBox(trimB, x, 5.45, 1.99, 1.5, 0.12, 0.16);
    addBox(trimB, x, 3.95, 1.99, 1.5, 0.12, 0.16);
    addBox(trimB, x - 0.7, 4.7, 1.99, 0.12, 1.5, 0.16);
    addBox(trimB, x + 0.7, 4.7, 1.99, 0.12, 1.5, 0.16);
    addBox(trimB, x, 4.7, 2.0, 0.07, 1.4, 0.12);
    addBox(trimB, x, 4.7, 2.0, 1.3, 0.07, 0.12);
    addBox(stoneB, x, 3.84, 2.1, 1.62, 0.14, 0.3);
  }
  addBox(trimB, 0, 6.04, 2.12, 7.2, 0.14, 0.22);
  addBox(trimB, 0, 3.2, 2.12, 7.2, 0.1, 0.18);
  // Balcony under the centre window.
  addBox(bronzeB, 0, 3.98, 2.28, 1.5, 0.08, 0.4);
  addBox(bronzeB, 0, 4.42, 2.47, 1.5, 0.06, 0.06);
  for (const x of [-0.72, -0.36, 0, 0.36, 0.72]) addBox(bronzeB, x, 4.2, 2.47, 0.04, 0.46, 0.04);

  // Roof, fascia, gutter, downspout and chimney.
  root.addChild(roofSlope(device, 3.88, 2.62, 6.2, 0, 7.02, slate));
  root.addChild(roofSlope(device, 3.88, -2.62, 6.2, 0, 7.02, slate));
  addBox(trimB, 0, 6.16, 2.66, 7.9, 0.16, 0.14);
  addBox(dark, 0, 6.29, 2.69, 7.9, 0.1, 0.1);
  addBox(dark, 3.46, 3.1, 2.56, 0.09, 6.2, 0.09);
  addBox(brickB, 2.35, 7.35, -0.5, 0.72, 1.4, 0.72);
  addBox(stoneB, 2.35, 8.08, -0.5, 0.86, 0.1, 0.86);

  // Side and rear walls: the right side is the one the camera can see.
  addBox(wall, -3.5, 3.1, 0, 0.28, 6.2, 4);
  addBox(sideWall, 3.5, 3.1, 0, 0.28, 6.2, 4);
  addBox(wall, 0, 3.1, -2, 7, 6.2, 0.28);
  // Stone base, string course, service door, small window and rain goods.
  addBox(stoneB, 3.66, 0.3, 0, 0.06, 0.6, 4.02);
  addBox(trimB, 3.67, 3.22, 0, 0.1, 0.12, 4.02);
  addBox(greenB, 3.67, 1.02, -0.85, 0.08, 2.04, 0.96);
  addBox(trimB, 3.69, 2.1, -0.85, 0.06, 0.1, 1.08);
  addBox(trimB, 3.69, 1.02, -1.37, 0.06, 2.12, 0.08);
  addBox(trimB, 3.69, 1.02, -0.33, 0.06, 2.12, 0.08);
  addBox(bronzeB, 3.74, 1.0, -0.57, 0.04, 0.16, 0.05);
  addBox(step, 3.96, 0.04, -0.85, 0.55, 0.08, 1.2);

  addBox(glassB, 3.66, 4.62, 0.92, 0.04, 0.98, 1.06);
  addBox(trimB, 3.68, 5.14, 0.92, 0.08, 0.1, 1.24);
  addBox(trimB, 3.68, 4.1, 0.92, 0.08, 0.1, 1.24);
  addBox(trimB, 3.68, 4.62, 0.37, 0.08, 1.04, 0.1);
  addBox(trimB, 3.68, 4.62, 1.47, 0.08, 1.04, 0.1);
  addBox(trimB, 3.68, 4.64, 0.92, 0.07, 0.06, 1.16);
  addBox(trimB, 3.68, 4.64, 0.92, 0.06, 1.02, 0.07);
  addBox(stoneB, 3.73, 4.04, 0.92, 0.2, 0.12, 1.34);

  // Side downpipe with brackets.
  addBox(dark, 3.72, 3.1, 1.72, 0.1, 6.1, 0.1);
  for (const y of [1.4, 3.1, 4.8]) addBox(bronzeB, 3.67, y, 1.72, 0.12, 0.06, 0.18);
  addBox(dark, 3.8, 0.06, 1.72, 0.3, 0.12, 0.22);

  const ivyTexture = canvasTexture(device, ivyCanvas(46), 'slice-ivy', { repeat: false, smooth: true });
  const ivy = material([0.3, 0.5, 0.28], { gloss: 0.15 });
  ivy.diffuseMap = ivyTexture;
  ivy.opacityMap = ivyTexture;
  ivy.alphaTest = 0.35;
  ivy.update();
  root.addChild(sideQuad('ivy-front', device, 3.68, 2.75, -0.9, 1.9, 4.8, ivy));
  root.addChild(sideQuad('ivy-back', device, 3.7, 1.55, 0.45, 1.5, 3.1, ivy));

  root.addChild(renderEntity('cafe-walls', device, wall, plaster));
  root.addChild(renderEntity('cafe-side', device, sideWall, sidePlaster));
  root.addChild(renderEntity('cafe-step', device, step, stone));
  root.addChild(renderEntity('cafe-stone', device, stoneB, stone));
  root.addChild(renderEntity('cafe-trim', device, trimB, trim));
  root.addChild(renderEntity('cafe-band', device, bandB, band));
  root.addChild(renderEntity('cafe-wood', device, woodB, wood));
  root.addChild(renderEntity('cafe-glass', device, glassB, glass));
  root.addChild(renderEntity('cafe-bronze', device, bronzeB, bronze));
  root.addChild(renderEntity('cafe-side-door', device, greenB, greenWood));
  root.addChild(renderEntity('cafe-chimney', device, brickB, brick));
  root.addChild(renderEntity('cafe-dark', device, dark, bronze));
  root.addChild(renderEntity('cafe-glow', device, glow, material([1, 0.55, 0.25], { gloss: 0.1 })));

  root.addChild(awning(device, 4.8, 1.8, 3.08, 2.86, maroon));

  // Gable end triangles.
  for (const x of [-3.5, 3.5]) {
    const b = emptyBuffers();
    b.positions.push(x, 6.22, -2.6, x, 6.22, 2.6, x, 7.02, 0);
    b.normals.push(x < 0 ? -1 : 1, 0, 0, x < 0 ? -1 : 1, 0, 0, x < 0 ? -1 : 1, 0, 0);
    b.uvs.push(0, 0, 3, 0, 1.5, 1);
    b.indices.push(0, 1, 2);
    root.addChild(renderEntity('gable', device, b, plaster));
  }
}

// ---------------------------------------------------------------------------
// The asset preview line-up
// ---------------------------------------------------------------------------

function buildPreview(root: Entity, device: GraphicsDevice, assets: Record<SliceAssetKey, Entity>, light: Light): void {
  root.addChild(backdrop(device, light));
  const pavingTexture = canvasTexture(device, pavingCanvas(43), 'preview-paving', { repeat: true, smooth: true });
  const asphaltTexture = canvasTexture(device, asphalt(44), 'preview-asphalt', { repeat: true, smooth: true });
  root.addChild(ground('preview-ground', device, -16, -8, 16, 22, -0.02, 6, material([1, 1, 1], { gloss: 0.4, map: pavingTexture })));
  root.addChild(ground('preview-street', device, -16, 4.35, 16, 22, -0.17, 4, material([1, 1, 1], { gloss: 0.55, map: asphaltTexture })));

  placeOnGround(assets.tree, -3.3, 3.3, 0, 18, 5.2);
  placeOnGround(assets.lamp, 3.3, 3.0, 0, 90, 3.25);
  placeOnGround(assets.table, -1.4, 2.7, 0, 24, 0.74);
  placeOnGround(assets.chair, -1.4, 3.55, 0, 180, 0.92);
  placeOnGround(assets.chair, -1.4, 1.85, 0, 0, 0.92);

  for (const key of ['tree', 'lamp', 'table', 'chair'] as const) root.addChild(assets[key]);
}

// ---------------------------------------------------------------------------
// Slice entry
// ---------------------------------------------------------------------------

export async function createSlice(canvas: HTMLCanvasElement, light: Light): Promise<SliceHandle> {
  const preview = new URLSearchParams(window.location.search).get('preview') === 'assets';
  const stage = await Stage.create(canvas, {
    time: light === 'warm' ? 'dusk' : 'midday',
    weather: 'clear',
    quality: 'high',
  });
  const camera = stage.camera.camera;
  if (camera) {
    camera.fov = 35;
    camera.nearClip = 0.1;
    camera.farClip = 200;
  }
  stage.camera.setPosition(EYE);
  stage.camera.lookAt(TARGET);
  stage.setFocus(TARGET, 19);

  const root = new Entity('slice-b');
  stage.app.root.addChild(root);

  const keys = Object.keys(SLICE_ASSETS) as SliceAssetKey[];
  const loaded = await Promise.all(keys.map((key) => loadSliceAsset(stage.app, SLICE_ASSETS[key])));
  const assets = Object.fromEntries(keys.map((key, i) => [key, loaded[i]!])) as Record<SliceAssetKey, Entity>;

  if (preview) {
    tuneLamp(assets.lamp);
    buildPreview(root, stage.device, assets, light);
    stage.lamps.add({
      position: { x: 3.3, y: 3.0, z: 3.0 },
      kind: 'street',
      color: [1, 0.82, 0.55],
      intensity: 7,
      range: 10,
      spot: { innerAngle: 42, outerAngle: 86, pitch: 0 },
      glowSize: 2.4,
      groundY: 0,
    });
    const bounds = new BoundingBox(new Vec3(0, 4, -10), new Vec3(14, 10, 10));
    stage.setShadowCasterBounds(bounds);
  } else {
    tuneLamp(assets.lamp);
    buildCafe(root, stage.device, light);
    const chairB = assets.chair.clone();
    root.addChild(assets.tree);
    root.addChild(assets.lamp);
    root.addChild(assets.table);
    root.addChild(assets.chair);
    root.addChild(chairB);
    placeOnGround(assets.tree, -3.3, 3.3, 0, 18, 5.2);
    placeOnGround(assets.lamp, 3.3, 3.0, 0, 90, 3.25);
    placeOnGround(assets.table, -1.4, 2.7, 0, 24, 0.74);
    placeOnGround(assets.chair, -1.4, 3.55, 0, 180, 0.92);
    placeOnGround(chairB, -1.4, 1.85, 0, 0, 0.92);
    stage.lamps.add({
      position: { x: 3.3, y: 3.0, z: 3.0 },
      kind: 'street',
      color: [1, 0.82, 0.55],
      intensity: 3.2,
      range: 10,
      spot: { innerAngle: 40, outerAngle: 85, pitch: 0 },
      glowSize: 2.6,
      groundY: 0,
    });
    stage.lamps.add({
      position: { x: -0.1, y: 1.85, z: 0.15 },
      kind: 'shop',
      color: [1, 0.72, 0.42],
      intensity: 0.9,
      range: 7,
      glowSize: 0,
      groundY: 0,
    });
    const bounds = new BoundingBox(new Vec3(0, 3.4, 0.8), new Vec3(9, 8.2, 10));
    stage.setShadowCasterBounds(bounds);
  }

  const ready = new Promise<void>((resolve) => {
    let frames = 0;
    const onFrame = (): void => {
      frames += 1;
      if (frames >= 2) {
        stage.app.off('frameend', onFrame);
        resolve();
      }
    };
    stage.app.on('frameend', onFrame);
  });

  let disposed = false;
  return {
    ready,
    deviceType: stage.deviceType,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      root.destroy();
      stage.app.destroy();
    },
  };
}
