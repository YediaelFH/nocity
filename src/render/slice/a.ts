/**
 * Approach A of the café-frontage feasibility proof: procedural form.
 *
 * One café frontage, sidewalk, tree, street lamp, and bistro set built from
 * beveled volumes, real roof planes, a sagging cloth awning, and smooth
 * ellipsoid canopies. No external assets, no voxel grid.
 */
import { BoundingBox, Color, Entity, Mesh, MeshInstance, StandardMaterial, Vec3 } from 'playcanvas';
import { Stage } from '../stage';
import type { GeometrySet, V3 } from './aGeometry';
import {
  addAwning,
  addBox,
  addCylinder,
  addEllipsoid,
  addGableRoof,
  addQuad,
  addQuadUv,
  addTube,
  appendTransformed,
  triangleCount,
} from './aGeometry';
import type { SliceMaterialKey } from './aMaterials';
import { createSliceMaterials } from './aMaterials';

export interface SliceHandle {
  ready: Promise<void>;
  dispose(): void;
  deviceType: string;
}

/** Front plane of the café, facing +z. */
const FRONT_Z = 1.2;
const WIDTH = 7;
const DEPTH = 4;
const CENTER_Z = FRONT_Z - DEPTH / 2;
const EAVE_Y = 6.2;
const GROUND_TOP = 3.5;
const UPPER_BOTTOM = 3.58;
const SIDEWALK_FRONT = 3.4;
const CURB_Z = 3.52;

const SHOP_TOP = 2.9;
const SHOP_BOTTOM = 0.15;
const GLASS_Z = FRONT_Z - 0.36;

function meshEntity(
  stage: Stage,
  set: GeometrySet,
  materials: Record<SliceMaterialKey, StandardMaterial>,
): Entity {
  const instances: MeshInstance[] = [];
  for (const key of Object.keys(set) as SliceMaterialKey[]) {
    const data = set[key];
    if (!data || data.indices.length === 0) continue;
    const mesh = new Mesh(stage.device);
    mesh.setPositions(data.positions);
    mesh.setNormals(data.normals);
    mesh.setUvs(0, data.uvs);
    mesh.setIndices(data.indices);
    mesh.update();
    const instance = new MeshInstance(mesh, materials[key]);
    instance.castShadow = key !== 'glass' && key !== 'interior' && key !== 'lampGlow';
    instances.push(instance);
  }
  const entity = new Entity('slice-a');
  entity.addComponent('render', {
    meshInstances: instances,
    castShadows: true,
    receiveShadows: true,
  });
  stage.app.root.addChild(entity);
  return entity;
}

/** A plane with a clamped texture, facing +z. */
function addFrontPlane(
  set: GeometrySet,
  key: SliceMaterialKey,
  cx: number,
  cy: number,
  z: number,
  w: number,
  h: number,
): void {
  // Canvas row 0 samples at V=0, so the top edge of a canvas map needs V=0.
  addQuadUv(
    set,
    key,
    [
      [cx - w / 2, cy - h / 2, z],
      [cx + w / 2, cy - h / 2, z],
      [cx + w / 2, cy + h / 2, z],
      [cx - w / 2, cy + h / 2, z],
    ],
    [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ],
    [0, 0, 1],
  );
}

function addPlantCluster(
  set: GeometrySet,
  cx: number,
  cy: number,
  cz: number,
  spread: number,
  count: number,
  phase: number,
): void {
  for (let i = 0; i < count; i++) {
    const angle = phase + i * 2.399;
    const radius = spread * (0.15 + ((i * 37) % 11) / 18);
    const x = cx + Math.cos(angle) * radius;
    const z = cz + Math.sin(angle) * radius * 0.55;
    const r = 0.07 + ((i * 13) % 7) * 0.012;
    addEllipsoid(
      set,
      i % 3 === 0 ? 'leafMid' : 'leafDeep',
      [x, cy + r * 0.5, z],
      [r, r * 0.85, r],
      7,
      4,
      angle,
      0.12,
    );
    if (i % 2 === 0) {
      addEllipsoid(
        set,
        'flower',
        [x + Math.cos(angle + 1) * r * 0.6, cy + r * 1.05, z + Math.sin(angle + 1) * r * 0.4],
        [r * 0.45, r * 0.38, r * 0.45],
        6,
        3,
        angle * 2,
        0.1,
      );
    }
  }
}

function addFlowerBox(
  set: GeometrySet,
  cx: number,
  topY: number,
  cz: number,
  width: number,
): void {
  addBox(set, 'terracotta', cx, topY - 0.11, cz, width, 0.22, 0.24, 0.02);
  addBox(set, 'soil', cx, topY + 0.005, cz, width - 0.08, 0.03, 0.18, 0.01);
  addPlantCluster(set, cx, topY + 0.06, cz, width * 0.34, 7, cx * 3.1);
  for (let i = 0; i < 4; i++) {
    const x = cx - width * 0.34 + (width * 0.68 * i) / 3;
    addEllipsoid(set, 'leafMid', [x, topY - 0.12, cz + 0.15], [0.09, 0.13, 0.07], 6, 4, i, 0.14);
  }
}

function addUpperWindow(set: GeometrySet, cx: number): void {
  const y = 4.95;
  const glassW = 0.98;
  const glassH = 1.4;
  const z = FRONT_Z;
  addBox(set, 'woodDark', cx, y, z + 0.02, 1.12, 1.56, 0.05, 0.012);
  addFrontPlane(set, 'upperGlass', cx, y, z + 0.055, glassW, glassH);
  addBox(set, 'trim', cx - glassW / 2 - 0.055, y, z + 0.075, 0.11, glassH + 0.28, 0.13, 0.018);
  addBox(set, 'trim', cx + glassW / 2 + 0.055, y, z + 0.075, 0.11, glassH + 0.28, 0.13, 0.018);
  addBox(set, 'trim', cx, y + glassH / 2 + 0.1, z + 0.075, glassW + 0.22, 0.12, 0.13, 0.018);
  addBox(set, 'trim', cx, y - glassH / 2 - 0.055, z + 0.075, glassW + 0.24, 0.09, 0.15, 0.018);
  addBox(set, 'woodDark', cx, y, z + 0.085, 0.032, glassH, 0.035, 0);
  addBox(set, 'woodDark', cx, y + 0.05, z + 0.085, glassW, 0.03, 0.035, 0);
  addBox(set, 'trim', cx, y - glassH / 2 - 0.15, z + 0.1, 1.3, 0.1, 0.2, 0.02);
  addBox(set, 'trim', cx, y - glassH / 2 - 0.24, z + 0.055, 1.12, 0.12, 0.1, 0.01);
}

function addChair(local: GeometrySet): void {
  addBox(local, 'woodWarm', 0, 0.45, 0, 0.42, 0.055, 0.42, 0.025);
  for (const x of [-0.17, 0.17]) {
    for (const z of [-0.17, 0.17]) {
      addCylinder(local, 'metal', [x, 0, z], [x, 0.44, z], 0.019, 0.016, 7, true);
    }
  }
  for (const x of [-0.17, 0.17]) {
    addCylinder(local, 'woodWarm', [x, 0.44, -0.19], [x, 1.0, -0.19], 0.022, 0.018, 7, true);
  }
  for (const y of [0.63, 0.79, 0.93]) {
    addBox(local, 'woodWarm', 0, y, -0.19, 0.35, 0.055, 0.035, 0.012);
  }
  const hoop: { p: V3; r: number }[] = [];
  for (let i = 0; i <= 8; i++) {
    const angle = Math.PI * (i / 8);
    hoop.push({
      p: [-0.17 + 0.34 * (i / 8), 1.0 + Math.sin(angle) * 0.09, -0.19],
      r: 0.021,
    });
  }
  addTube(local, 'woodWarm', hoop, 5, true);
}

function addBistroTable(local: GeometrySet): void {
  addCylinder(local, 'woodWarm', [0, 0.76, 0], [0, 0.82, 0], 0.46, 0.46, 24, true);
  addCylinder(local, 'metal', [0, 0.04, 0], [0, 0.76, 0], 0.07, 0.048, 10, true);
  addCylinder(local, 'metal', [0, 0, 0], [0, 0.045, 0], 0.27, 0.25, 16, true);
  addCylinder(local, 'metal', [0, 0.18, 0], [0, 0.21, 0], 0.1, 0.09, 12, true);
  addCylinder(local, 'trim', [0.2, 0.825, 0.08], [0.2, 0.9, 0.08], 0.055, 0.05, 12, true);
  addCylinder(local, 'trim', [0.2, 0.825, 0.08], [0.2, 0.835, 0.08], 0.09, 0.09, 14, true);
  addCylinder(local, 'terracotta', [-0.18, 0.82, 0.06], [-0.18, 0.95, 0.06], 0.055, 0.045, 9, true);
  addPlantCluster(local, -0.18, 0.97, 0.06, 0.09, 3, 1.4);
}

function addSconce(set: GeometrySet, x: number, y: number, z: number): void {
  addBox(set, 'brass', x, y + 0.16, z + 0.09, 0.05, 0.32, 0.18, 0.01);
  addCylinder(set, 'metal', [x, y + 0.05, z + 0.16], [x, y + 0.05, z + 0.28], 0.018, 0.018, 6, true);
  addEllipsoid(set, 'lampGlow', [x, y - 0.05, z + 0.31], [0.095, 0.12, 0.095], 10, 6, 0.3, 0.02);
  addCylinder(set, 'brass', [x, y + 0.05, z + 0.31], [x, y + 0.1, z + 0.31], 0.055, 0.03, 8, true);
}

function buildFacade(set: GeometrySet): void {
  addBox(set, 'plaster', -3.125, 1.75, FRONT_Z - 0.18, 0.75, GROUND_TOP, 0.36, 0.05);
  addBox(set, 'plaster', 1.7, 1.75, FRONT_Z - 0.18, 0.3, GROUND_TOP, 0.36, 0.04);
  addBox(set, 'plaster', 3.175, 1.75, FRONT_Z - 0.18, 0.65, GROUND_TOP, 0.36, 0.05);
  addBox(set, 'plaster', -0.6, (SHOP_TOP + GROUND_TOP) / 2, FRONT_Z - 0.18, 4.3, GROUND_TOP - SHOP_TOP, 0.36, 0.04);
  addBox(set, 'plaster', 2.35, (2.35 + GROUND_TOP) / 2, FRONT_Z - 0.18, 1.0, GROUND_TOP - 2.35, 0.36, 0.03);
  addBox(set, 'plaster', -3.4, 1.75, CENTER_Z, 0.2, GROUND_TOP, DEPTH, 0.03);
  addBox(set, 'plaster', 3.4, 1.75, CENTER_Z, 0.2, GROUND_TOP, DEPTH, 0.03);

  // The right return is the other face in the review pose, so give it windows
  // instead of a blank wall.
  addBox(set, 'woodDark', 3.515, 4.85, 0.3, 0.06, 1.52, 1.06, 0.012);
  addQuadUv(
    set,
    'upperGlass',
    [
      [3.55, 4.18, 0.76],
      [3.55, 4.18, -0.16],
      [3.55, 5.5, -0.16],
      [3.55, 5.5, 0.76],
    ],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    [1, 0, 0],
  );
  addBox(set, 'woodDark', 3.555, 4.86, 0.3, 0.035, 1.3, 0.045, 0.005);
  addBox(set, 'trim', 3.54, 4.12, 0.3, 0.16, 0.1, 1.12, 0.015);
  addBox(set, 'trim', 3.54, 5.6, 0.3, 0.14, 0.1, 1.12, 0.012);
  addBox(set, 'woodDark', 3.515, 1.75, -0.2, 0.06, 1.32, 0.94, 0.012);
  addQuadUv(
    set,
    'upperGlass',
    [
      [3.55, 1.16, 0.18],
      [3.55, 1.16, -0.58],
      [3.55, 2.32, -0.58],
      [3.55, 2.32, 0.18],
    ],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    [1, 0, 0],
  );
  addBox(set, 'trim', 3.54, 1.1, -0.2, 0.16, 0.09, 0.98, 0.012);
  addCylinder(set, 'metal', [3.58, 0.12, 1.05], [3.58, 6.2, 1.05], 0.045, 0.045, 7, true);
  addBox(set, 'plaster', 0, (UPPER_BOTTOM + EAVE_Y) / 2, CENTER_Z, WIDTH, EAVE_Y - UPPER_BOTTOM, DEPTH, 0.14);
  addBox(set, 'plaster', 0, 1.75, CENTER_Z - 1.86, WIDTH, GROUND_TOP, 0.28, 0.04);
  addBox(set, 'trim', 0, 3.54, CENTER_Z, 7.34, 0.2, 4.14, 0.04);
  addBox(set, 'trim', 0, 6.14, CENTER_Z, 7.42, 0.23, 4.2, 0.04);
  addBox(set, 'stone', 0, 0.08, CENTER_Z, 7.16, 0.16, 4.16, 0.03);
  for (const x of [-3.42, 3.42]) {
    addBox(set, 'trim', x, 2.95, FRONT_Z + 0.015, 0.16, 5.8, 0.13, 0.02);
    addBox(set, 'trim', x, 0.75, FRONT_Z + 0.025, 0.24, 1.5, 0.16, 0.025);
  }

  addBox(set, 'woodDark', -2.72, 1.5, FRONT_Z - 0.22, 0.14, 2.78, 0.5, 0.02);
  addBox(set, 'woodDark', 1.52, 1.5, FRONT_Z - 0.22, 0.14, 2.78, 0.5, 0.02);
  addBox(set, 'woodDark', -0.6, SHOP_TOP - 0.045, FRONT_Z - 0.22, 4.3, 0.13, 0.5, 0.02);
  addBox(set, 'woodWarm', -0.6, SHOP_BOTTOM - 0.01, FRONT_Z - 0.22, 4.3, 0.14, 0.5, 0.02);
  addBox(set, 'woodDark', -0.6, 0.3, GLASS_Z + 0.005, 4.24, 0.24, 0.09, 0.012);
  addBox(set, 'woodDark', -0.6, 2.76, GLASS_Z + 0.005, 4.24, 0.1, 0.09, 0.012);
  addBox(set, 'woodDark', -0.6, 1.69, GLASS_Z + 0.005, 4.24, 0.045, 0.07, 0.008);
  for (const x of [-1.32, 0.12]) {
    addBox(set, 'woodDark', x, 1.55, GLASS_Z + 0.005, 0.075, 2.48, 0.08, 0.01);
  }
  for (const [x0, x1] of [
    [-2.68, -1.36],
    [-1.28, 0.08],
    [0.16, 1.48],
  ] as const) {
    addQuad(set, 'glass', [x0, 0.42, GLASS_Z], [x1, 0.42, GLASS_Z], [x1, 2.71, GLASS_Z], [x0, 2.71, GLASS_Z], [0, 0, 1]);
  }

  addBox(set, 'plaster', 0, 1.55, -1.36, 4.5, 2.72, 0.12, 0.02);
  addBox(set, 'plaster', -2.66, 1.5, -0.28, 0.1, 2.7, 2.2, 0.02);
  addBox(set, 'plaster', 1.54, 1.5, -0.28, 0.1, 2.7, 2.2, 0.02);
  addBox(set, 'woodDark', 0, 0.19, -0.25, 4.4, 0.1, 2.25, 0.02);
  addBox(set, 'woodWarm', 0, 2.9, -0.25, 4.4, 0.1, 2.25, 0.015);
  addFrontPlane(set, 'interior', 0, 1.52, -1.29, 4.26, 2.55);
  addBox(set, 'woodWarm', -1.05, 0.62, -0.5, 1.9, 0.88, 0.5, 0.02);
  addBox(set, 'stone', -1.05, 1.08, -0.5, 2.0, 0.06, 0.58, 0.015);
  for (const x of [-1.85, -0.55, 0.75]) {
    addCylinder(set, 'metal', [x, 2.42, -0.15], [x, 2.9, -0.15], 0.012, 0.012, 4, false);
    addEllipsoid(set, 'lampGlow', [x, 2.36, -0.15], [0.085, 0.11, 0.085], 8, 5, x, 0.02);
    addCylinder(set, 'metal', [x, 2.47, -0.15], [x, 2.52, -0.15], 0.09, 0.04, 8, true);
  }

  addBox(set, 'woodDark', 1.93, 1.2, FRONT_Z - 0.15, 0.1, 2.38, 0.35, 0.015);
  addBox(set, 'woodDark', 2.77, 1.2, FRONT_Z - 0.15, 0.1, 2.38, 0.35, 0.015);
  addBox(set, 'woodDark', 2.35, 2.34, FRONT_Z - 0.15, 0.94, 0.12, 0.35, 0.015);
  addBox(set, 'woodDark', 2.35, 0.05, FRONT_Z - 0.15, 0.94, 0.1, 0.35, 0.015);
  addQuad(
    set,
    'glass',
    [1.99, 0.14, FRONT_Z - 0.22],
    [2.71, 0.14, FRONT_Z - 0.22],
    [2.71, 2.27, FRONT_Z - 0.22],
    [1.99, 2.27, FRONT_Z - 0.22],
    [0, 0, 1],
  );
  addBox(set, 'woodDark', 2.35, 1.22, FRONT_Z - 0.19, 0.06, 2.12, 0.06, 0.005);
  addBox(set, 'woodDark', 2.35, 1.73, FRONT_Z - 0.19, 0.7, 0.05, 0.06, 0.005);
  addCylinder(set, 'brass', [2.63, 1.07, FRONT_Z - 0.1], [2.63, 1.36, FRONT_Z - 0.1], 0.024, 0.024, 8, true);
  addBox(set, 'brass', 2.63, 1.21, FRONT_Z - 0.15, 0.05, 0.34, 0.04, 0.008);
  addBox(set, 'stone', 2.35, 0.11, FRONT_Z + 0.29, 1.24, 0.12, 0.5, 0.02);
  addBox(set, 'metal', 2.35, 0.045, FRONT_Z + 0.31, 1.0, 0.02, 0.3, 0.005);

  addBox(set, 'woodDark', 0, 3.33, FRONT_Z + 0.03, 6.72, 0.56, 0.11, 0.02);
  addFrontPlane(set, 'sign', 0, 3.33, FRONT_Z + 0.092, 6.62, 0.48);
  addBox(set, 'brass', -3.06, 3.33, FRONT_Z + 0.07, 0.035, 0.48, 0.08, 0.008);
  addBox(set, 'brass', 3.06, 3.33, FRONT_Z + 0.07, 0.035, 0.48, 0.08, 0.008);

  addAwning(set, 'awning', 'cloth', {
    centerX: 0,
    halfWidth: 2.85,
    wallZ: FRONT_Z + 0.01,
    frontZ: FRONT_Z + 1.46,
    wallY: 3.04,
    frontY: 2.54,
    sag: 0.07,
    wave: 0.02,
    valanceDrop: 0.19,
    valanceScallop: 0.055,
    cols: 22,
    rows: 5,
  });
  for (const x of [-2.72, 2.72]) {
    addCylinder(set, 'brass', [x, 3.02, FRONT_Z + 0.02], [x, 2.55, FRONT_Z + 1.44], 0.024, 0.02, 6, true);
    addCylinder(set, 'brass', [x, 3.02, FRONT_Z + 0.02], [x, 2.44, FRONT_Z + 0.02], 0.022, 0.022, 6, true);
  }
  addSconce(set, -3.02, 2.38, FRONT_Z + 0.02);
  addSconce(set, 3.02, 2.38, FRONT_Z + 0.02);

  for (const x of [-2.2, 0, 2.2]) addUpperWindow(set, x);
  addFlowerBox(set, -2.2, 4.12, FRONT_Z + 0.18, 1.02);
  addFlowerBox(set, 2.2, 4.12, FRONT_Z + 0.18, 1.02);
  addBox(set, 'stone', 0, 4.12, FRONT_Z + 0.31, 1.5, 0.1, 0.56, 0.02);
  addBox(set, 'metal', 0, 4.19, FRONT_Z + 0.57, 1.46, 0.045, 0.045, 0.008);
  addBox(set, 'metal', 0, 4.19, FRONT_Z + 0.07, 1.46, 0.035, 0.035, 0.006);
  for (const x of [-0.7, 0.7]) {
    addCylinder(set, 'metal', [x, 4.17, FRONT_Z + 0.57], [x, 4.82, FRONT_Z + 0.57], 0.024, 0.024, 6, true);
  }
  addCylinder(set, 'metal', [-0.71, 4.82, FRONT_Z + 0.57], [0.71, 4.82, FRONT_Z + 0.57], 0.032, 0.032, 7, true);
  for (let i = 0; i < 6; i++) {
    const x = -0.58 + (1.16 * i) / 5;
    addCylinder(set, 'metal', [x, 4.2, FRONT_Z + 0.57], [x, 4.8, FRONT_Z + 0.57], 0.011, 0.011, 5, true);
  }
  addFlowerBox(set, -0.42, 4.26, FRONT_Z + 0.32, 0.7);

  addGableRoof(set, 'roof', 'plaster', 'trim', {
    centerX: 0,
    centerZ: CENTER_Z,
    halfWidth: WIDTH / 2,
    eaveFrontZ: DEPTH / 2 + 0.45,
    eaveBackZ: -DEPTH / 2 - 0.45,
    ridgeZ: 0,
    eaveY: EAVE_Y + 0.04,
    ridgeY: 7.42,
    overhangX: 0.18,
  });
  addCylinder(set, 'metal', [-3.73, 6.2, FRONT_Z + 0.48], [3.73, 6.2, FRONT_Z + 0.48], 0.09, 0.09, 8, true);
  addTube(
    set,
    'metal',
    [
      { p: [-3.42, 6.16, FRONT_Z + 0.46], r: 0.06 },
      { p: [-3.42, 0.52, FRONT_Z + 0.46], r: 0.06 },
      { p: [-3.42, 0.3, FRONT_Z + 0.64], r: 0.06 },
      { p: [-3.42, 0.18, FRONT_Z + 0.78], r: 0.055 },
    ],
    7,
    true,
  );
  for (const y of [2.0, 4.0, 5.8]) {
    addBox(set, 'metal', -3.42, y, FRONT_Z + 0.48, 0.16, 0.07, 0.12, 0.008);
  }
  addBox(set, 'stone', 1.9, 7.28, -1.62, 0.6, 1.55, 0.6, 0.05);
  addBox(set, 'trim', 1.9, 8.08, -1.62, 0.78, 0.1, 0.78, 0.02);
  for (const x of [1.78, 2.02]) {
    addCylinder(set, 'terracotta', [x, 8.12, -1.62], [x, 8.48, -1.62], 0.12, 0.1, 9, true);
  }
}

function buildTree(set: GeometrySet): void {
  const local: GeometrySet = {};
  addTube(
    local,
    'trunk',
    [
      { p: [0, 0, 0], r: 0.21 },
      { p: [0.03, 1.15, 0.01], r: 0.155 },
      { p: [-0.04, 2.25, 0.02], r: 0.115 },
      { p: [0.02, 3.05, 0.03], r: 0.08 },
    ],
    9,
    true,
  );
  addTube(local, 'trunk', [{ p: [-0.01, 2.3, 0.02], r: 0.07 }, { p: [-0.62, 3.55, 0.22], r: 0.045 }, { p: [-0.88, 4.15, 0.28], r: 0.028 }], 6, true);
  addTube(local, 'trunk', [{ p: [0.01, 2.55, 0.02], r: 0.065 }, { p: [0.55, 3.65, 0.32], r: 0.04 }, { p: [0.8, 4.2, 0.4], r: 0.025 }], 6, true);
  addTube(local, 'trunk', [{ p: [0.01, 2.75, 0.02], r: 0.06 }, { p: [0.08, 3.9, -0.42], r: 0.04 }, { p: [0.05, 4.55, -0.52], r: 0.025 }], 6, true);

  const lobes: { p: V3; r: V3; key: SliceMaterialKey; sides: number; rings: number; phase: number }[] = [
    { p: [0, 4.55, 0], r: [1.15, 1.02, 1.1], key: 'leafDeep', sides: 14, rings: 7, phase: 0.3 },
    { p: [-0.92, 4.85, 0.2], r: [0.82, 0.75, 0.8], key: 'leafMid', sides: 12, rings: 6, phase: 1.1 },
    { p: [0.88, 4.78, 0.42], r: [0.84, 0.78, 0.8], key: 'leafMid', sides: 12, rings: 6, phase: 2.2 },
    { p: [-0.22, 5.38, 0.08], r: [0.9, 0.82, 0.9], key: 'leafDeep', sides: 13, rings: 7, phase: 3.1 },
    { p: [0.38, 5.46, 0.52], r: [0.7, 0.64, 0.7], key: 'leafLight', sides: 10, rings: 5, phase: 4.2 },
    { p: [-0.78, 5.48, 0.66], r: [0.66, 0.6, 0.66], key: 'leafLight', sides: 10, rings: 5, phase: 5.4 },
    { p: [0.18, 5.92, 0.06], r: [0.62, 0.58, 0.62], key: 'leafMid', sides: 10, rings: 5, phase: 6.1 },
    { p: [-0.55, 4.35, 0.85], r: [0.58, 0.52, 0.55], key: 'leafDeep', sides: 9, rings: 5, phase: 7.2 },
  ];
  for (const lobe of lobes) {
    addEllipsoid(local, lobe.key, lobe.p, lobe.r, lobe.sides, lobe.rings, lobe.phase, 0.09);
  }
  // A flowering tree: a few blossom clusters catch the warm key light.
  const blossoms: { p: V3; r: V3; phase: number }[] = [
    { p: [-0.3, 5.98, 0.55], r: [0.22, 0.18, 0.2], phase: 0.4 },
    { p: [0.3, 6.05, 0.42], r: [0.18, 0.15, 0.18], phase: 0.9 },
    { p: [0.62, 5.6, -0.1], r: [0.2, 0.17, 0.2], phase: 1.7 },
    { p: [0.1, 5.72, -0.6], r: [0.17, 0.14, 0.17], phase: 2.1 },
    { p: [-1.0, 5.25, -0.2], r: [0.2, 0.17, 0.2], phase: 2.9 },
    { p: [-0.82, 5.48, 0.35], r: [0.17, 0.14, 0.17], phase: 3.3 },
    { p: [-0.1, 5.05, 1.0], r: [0.21, 0.18, 0.2], phase: 4.1 },
    { p: [0.45, 4.95, 0.78], r: [0.17, 0.14, 0.17], phase: 4.5 },
    { p: [0.5, 5.9, 0.35], r: [0.19, 0.16, 0.19], phase: 5.3 },
    { p: [-0.55, 6.1, 0.2], r: [0.16, 0.13, 0.16], phase: 5.8 },
    { p: [-0.65, 4.8, 0.9], r: [0.18, 0.15, 0.18], phase: 6.3 },
    { p: [0.15, 5.4, 1.15], r: [0.16, 0.13, 0.16], phase: 6.8 },
  ];
  for (const blossom of blossoms) {
    addEllipsoid(local, 'flower', blossom.p, blossom.r, 8, 5, blossom.phase, 0.12);
  }
  appendTransformed(set, local, 0, -3.3, 0, 3.3);
  addCylinder(set, 'stone', [-3.3, 0.11, 3.3], [-3.3, 0.15, 3.3], 0.92, 0.88, 18, true);
  addCylinder(set, 'soil', [-3.3, 0.15, 3.3], [-3.3, 0.17, 3.3], 0.76, 0.76, 18, true);
}

function buildBackground(set: GeometrySet): void {
  // The neighbour across the side street turns the café into a corner. It sits
  // far enough back to frame the hero without competing with it, and its
  // openings are inset so the wall does not read as a grid of bright squares.
  const bx = 15.2;
  const bz = -10.6;
  const bw = 8.2;
  const bh = 5.4;
  const bd = 7.0;
  addBox(set, 'background', bx, bh / 2, bz, bw, bh, bd, 0.1);
  addBox(set, 'background', bx, bh + 0.2, bz, bw + 0.35, 0.4, bd + 0.3, 0.04);
  addBox(set, 'trim', bx, 2.05, bz + bd / 2 + 0.02, bw + 0.12, 0.16, 0.12, 0.015);
  addBox(set, 'trim', bx, bh - 0.62, bz + bd / 2 + 0.02, bw + 0.16, 0.14, 0.14, 0.015);
  const front = bz + bd / 2 + 0.015;
  for (let row = 0; row < 3; row++) {
    const y = 2.35 + row * 1.2;
    for (let col = 0; col < 5; col++) {
      if ((row + col) % 2 === 1) continue;
      const x = bx - 3.1 + col * 1.55;
      const w = col % 2 === 0 ? 0.46 : 0.38;
      const h = row % 2 === 0 ? 0.66 : 0.55;
      addBox(set, 'woodDark', x, y, front, w + 0.1, h + 0.12, 0.04, 0.006);
      addBox(set, 'backgroundWindow', x, y, front + 0.03, w, h, 0.04, 0.005);
      addBox(set, 'trim', x, y - h / 2 - 0.06, front + 0.06, w + 0.18, 0.06, 0.16, 0.008);
    }
  }
  // Side windows on the return that faces the camera.
  for (let row = 0; row < 3; row++) {
    const y = 3.35 + row * 1.25;
    for (let col = 0; col < 4; col++) {
      addBox(set, 'woodDark', bx - bw / 2 - 0.02, y, bz - 2.3 + col * 1.35, 0.04, 0.78, 0.58, 0.006);
      addBox(set, 'backgroundWindow', bx - bw / 2 - 0.045, y, bz - 2.3 + col * 1.35, 0.03, 0.62, 0.44, 0.005);
    }
  }
  addBox(set, 'woodDark', bx, 1.15, front, bw - 0.2, 1.1, 0.08, 0.01);
  for (const x of [bx - 2.5, bx - 0.5, bx + 1.5]) {
    addBox(set, 'backgroundWindow', x, 1.25, front + 0.04, 1.15, 0.64, 0.04, 0.005);
  }
  addBox(set, 'cloth', bx, 1.98, front + 0.52, bw - 1.4, 0.06, 1.1, 0.02);
  // Roof clutter: a water tank and a vent, so the silhouette is not a slab.
  addCylinder(set, 'metal', [bx - 1.3, bh + 0.4, bz - 0.8], [bx - 1.3, bh + 1.7, bz - 0.8], 0.48, 0.42, 10, true);
  addBox(set, 'metal', bx - 1.3, bh + 1.85, bz - 0.8, 1.1, 0.12, 1.1, 0.02);
  addBox(set, 'background', bx + 2.2, bh + 0.65, bz + 0.6, 0.9, 1.1, 0.9, 0.03);

  // A second neighbour behind the tree, closing the left of the street.
  const lx = -12.4;
  const lz = -10.8;
  addBox(set, 'background', lx, 3.2, lz, 8.6, 6.4, 6.8, 0.08);
  addBox(set, 'background', lx, 6.6, lz, 8.9, 0.4, 7.1, 0.03);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      addBox(set, 'woodDark', lx - 2.9 + col * 1.9, 2.4 + row * 1.3, lz + 3.41, 0.5, 0.76, 0.04, 0.006);
      addBox(set, 'backgroundWindow', lx - 2.9 + col * 1.9, 2.4 + row * 1.3, lz + 3.44, 0.38, 0.62, 0.03, 0.004);
    }
  }

  // Fog-softened skyline behind the café.
  const far: [number, number, number, number, number, number][] = [
    [-8.5, 5.2, -22, 7.5, 10.4, 6.5],
    [0.5, 5.3, -27, 8.2, 10.6, 7.0],
  ];
  for (const [x, y, z, w, h, d] of far) {
    addBox(set, 'background', x, y, z, w, h, d, 0.08);
    addBox(set, 'background', x, h + 0.2, z, w + 0.3, 0.35, d + 0.3, 0.03);
    const rows = [2.4, 4.2, 6.0, 7.8, 9.6].filter((v) => v < h - 0.8);
    rows.forEach((wy, row) => {
      for (let i = 0; i < 4; i++) {
        if ((row + i) % 2 === 1) continue;
        addBox(set, 'woodDark', x - w * 0.36 + i * (w * 0.72) / 3, wy, z + d / 2 + 0.02, 0.58, 0.8, 0.04, 0.006);
        addBox(set, 'backgroundWindow', x - w * 0.36 + i * (w * 0.72) / 3, wy, z + d / 2 + 0.045, 0.42, 0.62, 0.04, 0.005);
      }
    });
  }
}

function buildLamp(set: GeometrySet): void {
  const local: GeometrySet = {};
  addCylinder(local, 'stone', [0, 0, 0], [0, 0.13, 0], 0.3, 0.26, 12, true);
  addCylinder(local, 'metal', [0, 0.13, 0], [0, 0.48, 0], 0.19, 0.14, 12, true);
  addCylinder(local, 'metal', [0, 0.48, 0], [0, 2.95, 0], 0.075, 0.05, 10, true);
  for (const y of [0.48, 1.0, 2.9]) {
    addCylinder(local, 'metal', [0, y, 0], [0, y + 0.04, 0], y === 2.9 ? 0.12 : 0.1, y === 2.9 ? 0.12 : 0.1, 12, true);
  }
  addCylinder(local, 'lampGlow', [0, 2.98, 0], [0, 3.46, 0], 0.16, 0.22, 8, true);
  addCylinder(local, 'metal', [0, 2.95, 0], [0, 3.0, 0], 0.19, 0.2, 8, true);
  addCylinder(local, 'metal', [0, 3.44, 0], [0, 3.52, 0], 0.23, 0.18, 8, true);
  addCylinder(local, 'metal', [0, 3.52, 0], [0, 3.7, 0], 0.27, 0.04, 10, true);
  addEllipsoid(local, 'brass', [0, 3.73, 0], [0.055, 0.075, 0.055], 8, 5, 0, 0.02);
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2;
    addBox(
      local,
      'metal',
      Math.cos(angle) * 0.2,
      3.22,
      Math.sin(angle) * 0.2,
      0.03,
      0.48,
      0.03,
      0.006,
    );
  }
  appendTransformed(set, local, 0, 3.3, 0, 3.0);
}

function buildBistro(set: GeometrySet): void {
  const table: GeometrySet = {};
  addBistroTable(table);
  appendTransformed(set, table, 0, -1.4, 0, 2.7);
  const chair: GeometrySet = {};
  addChair(chair);
  appendTransformed(set, chair, 90, -2.1, 0, 2.62);
  appendTransformed(set, chair, -90, -0.7, 0, 2.78);
}

function glowQuad(set: GeometrySet, cx: number, y: number, cz: number, w: number, d: number): void {
  addQuadUv(
    set,
    'glow',
    [
      [cx - w / 2, y, cz - d / 2],
      [cx + w / 2, y, cz - d / 2],
      [cx + w / 2, y, cz + d / 2],
      [cx - w / 2, y, cz + d / 2],
    ],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    [0, 1, 0],
  );
}

function buildGround(set: GeometrySet): void {
  addBox(set, 'paving', 0, 0.03, (FRONT_Z + SIDEWALK_FRONT) / 2, 80, 0.12, SIDEWALK_FRONT - FRONT_Z, 0.02);
  addBox(set, 'stone', 0, 0.055, CURB_Z, 80, 0.15, 0.24, 0.02);
  addBox(set, 'street', 0, -0.03, CURB_Z + 5.2, 80, 0.08, 10.2, 0.02);
  // Ground continues behind the café so the skyline never floats on a void.
  addBox(set, 'street', 0, -0.03, -18, 80, 0.08, 38, 0.02);
  addBox(set, 'stone', 0, 0.012, CURB_Z + 0.2, 80, 0.02, 0.16, 0.004);
  addBox(set, 'terracotta', 3.18, 0.28, 2.18, 0.5, 0.32, 0.42, 0.02);
  addBox(set, 'soil', 3.18, 0.45, 2.18, 0.42, 0.04, 0.34, 0.01);
  addPlantCluster(set, 3.18, 0.5, 2.18, 0.16, 7, 2.6);

  // Warm pools under the storefront and lamp, plus wet-street reflections.
  for (const x of [-2.1, -0.4, 1.3]) glowQuad(set, x, 0.096, 2.55, 2.8, 1.5);
  glowQuad(set, 3.3, 0.096, 3.0, 3.1, 3.1);
  for (const x of [-2.1, -0.4, 1.3, 3.3]) glowQuad(set, x, 0.018, 7.4, 1.0, 6.2);
}

function createSky(stage: Stage, light: 'neutral' | 'warm'): Entity {
  // A single quad with a vertex-colour vertical gradient: smooth sky, one draw.
  const zenith = light === 'warm' ? [0.045, 0.035, 0.11] : [0.1, 0.21, 0.44];
  const horizon = light === 'warm' ? [0.78, 0.3, 0.17] : [0.6, 0.7, 0.76];
  const mesh = new Mesh(stage.device);
  mesh.setPositions([-150, -14, -34, 150, -14, -34, 150, 60, -34, -150, 60, -34]);
  mesh.setNormals([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  mesh.setColors(
    [
      horizon[0]!,
      horizon[1]!,
      horizon[2]!,
      horizon[0]!,
      horizon[1]!,
      horizon[2]!,
      zenith[0]!,
      zenith[1]!,
      zenith[2]!,
      zenith[0]!,
      zenith[1]!,
      zenith[2]!,
    ],
    3,
  );
  mesh.setUvs(0, [0, 0, 1, 0, 1, 1, 0, 1]);
  mesh.setIndices([0, 1, 2, 0, 2, 3]);
  mesh.update();
  const material = new StandardMaterial();
  material.useLighting = false;
  material.useSkybox = false;
  material.useFog = false;
  material.diffuse = new Color(0, 0, 0);
  material.emissive = new Color(1, 1, 1);
  material.emissiveVertexColor = true;
  material.emissiveIntensity = 1;
  material.update();
  const entity = new Entity('slice-a-sky');
  entity.addComponent('render', {
    meshInstances: [new MeshInstance(mesh, material)],
    castShadows: false,
    receiveShadows: false,
  });
  return entity;
}

function createSliceSet(): GeometrySet {
  const set: GeometrySet = {};
  buildGround(set);
  buildFacade(set);
  buildTree(set);
  buildBackground(set);
  buildLamp(set);
  buildBistro(set);
  return set;
}

export async function createSlice(
  canvas: HTMLCanvasElement,
  light: 'neutral' | 'warm',
): Promise<SliceHandle> {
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
  // The product sky dome is being reverted; hide it and use a module-local
  // banded gradient backdrop plus a matching clear color.
  const skyDome = stage.app.root.findByName('sky');
  if (skyDome) skyDome.enabled = false;
  const clear = light === 'warm' ? new Color(0.42, 0.28, 0.34) : new Color(0.62, 0.7, 0.78);
  if (camera) camera.clearColor = clear;
  stage.onUpdate(() => {
    if (camera) camera.clearColor = clear;
  });
  stage.camera.setPosition(10.5, 5.2, 15.5);
  stage.camera.lookAt(new Vec3(0, 2.4, 0));
  stage.setFocus({ x: 0, y: 2.4, z: 0 }, 19);
  const bounds = new BoundingBox();
  bounds.setMinMax(new Vec3(-6.4, -0.2, -4.6), new Vec3(6.4, 8.8, 5.4));
  stage.setShadowCasterBounds(bounds);

  const materials = createSliceMaterials(stage.device, light);
  const set = createSliceSet();
  const entity = meshEntity(stage, set, materials);
  stage.app.root.addChild(createSky(stage, light));

  // A direct interior fill, independent of the environment's lamp blend, so the
  // storefront reads through the glass in both states.
  const interiorLight = new Entity('slice-a-interior-fill');
  interiorLight.addComponent('light', {
    type: 'omni',
    color: new Color(1, 0.68, 0.4),
    intensity: light === 'warm' ? 0.75 : 1.4,
    range: 5,
    castShadows: false,
  });
  interiorLight.setPosition(0, 2.1, -0.3);
  entity.addChild(interiorLight);

  stage.lamps.add({
    position: { x: 3.3, y: 3.2, z: 3.0 },
    kind: 'street',
    color: [1, 0.82, 0.55],
    intensity: 6,
    range: 9,
    spot: { innerAngle: 40, outerAngle: 85, pitch: 0 },
    glowSize: 2.6,
    groundY: 0.1,
  });
  stage.lamps.add({
    position: { x: -0.1, y: 2.35, z: -0.45 },
    kind: 'shop',
    color: [1, 0.72, 0.42],
    intensity: 2.4,
    range: 6.5,
    glowSize: 0,
    groundY: 0.1,
  });

  const triangles = triangleCount(set);
  console.info(`[slice A] ${Math.round(triangles)} triangles, ${Object.keys(set).length} materials`);

  const firstFrame = new Promise<void>((resolve) => {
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
    ready: firstFrame,
    deviceType: stage.deviceType,
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      stage.app.destroy();
    },
  };
}
