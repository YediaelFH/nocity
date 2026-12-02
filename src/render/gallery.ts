import { Entity, Vec3 } from 'playcanvas';
import { generateDescriptor } from '../core';
import type { Descriptor } from '../core';
import { allBoxes, box, buildBlueprint, registry } from '../core/kit';
import type { Box, DetailLevel, Slot, SlotKind } from '../core/kit';
import { mulberry32 } from '../core/prng';
import { fnv1a32 } from '../core/hash';
import { createDebugPanel } from '../ui/debugPanel';
import { boxesToEntity } from './boxMesh';
import { CameraRig } from './cameraRig';
import { BUILDING_MESH_OPTIONS } from './cityMaterials';
import { TIMES_OF_DAY, WEATHERS } from './environment';
import type { TimeOfDay, Weather } from './environment';
import { Stage } from './stage';

const FLOOR_COLUMNS = [1, 4, 12] as const;
const COLUMN_SPACING = 6;
const ROW_SPACING = 7;
const DECOR_SPACING = 4.5;

interface Label {
  element: HTMLDivElement;
  position: Vec3;
}

/** A fixed Descriptor for one gallery building. Never reads user data. */
function galleryDescriptor(archetype: Descriptor['archetype'], floors: number): Descriptor {
  return {
    ...generateDescriptor({
      thread: `gallery-${archetype}-${floors}`,
      floors,
      reopenedFloors: floors === 12 ? [5] : [],
      beacon: floors === 12,
      title: archetype,
      district: 'Gallery',
    }),
    archetype,
  };
}

/** A sample slot of `kind` on a plain 2.4 × 1.6 × 2.4 block centered at the origin. */
function sampleSlot(kind: SlotKind): Slot {
  switch (kind) {
    case 'facade':
    case 'ledge':
    case 'balcony':
      return { kind, facing: 'south', min: { x: -0.9, y: 0.2, z: 1.2 }, max: { x: 0.9, y: 1.4, z: 1.5 } };
    case 'roof':
      return { kind, facing: 'up', min: { x: -1, y: 1.6, z: -1 }, max: { x: 1, y: 3, z: 1 } };
    case 'ground':
      return { kind, facing: 'up', min: { x: -1, y: 0, z: 1.3 }, max: { x: 1, y: 1.2, z: 2 } };
  }
}

function offset(boxes: readonly Box[], dx: number, dz: number): Box[] {
  return boxes.map((b) => ({ ...b, x: b.x + dx, z: b.z + dz }));
}

/**
 * The `?gallery` page: every archetype module at 1, 4, and 12 floors, and
 * every decoration module in a sample slot of each kind it fits. Uses the
 * spike's stage, so modules are reviewed in their real lighting (decision #30).
 */
export async function createGallery(canvas: HTMLCanvasElement): Promise<{ deviceType: string }> {
  const params = new URLSearchParams(window.location.search);
  const timeParam = params.get('time');
  const weatherParam = params.get('weather');
  const time = (TIMES_OF_DAY as readonly string[]).includes(timeParam ?? '') ? (timeParam as TimeOfDay) : 'dusk';
  const weather = (WEATHERS as readonly string[]).includes(weatherParam ?? '') ? (weatherParam as Weather) : 'clear';
  const stage = await Stage.create(canvas, {
    time,
    weather,
    quality: params.get('quality') === 'low' ? 'low' : 'high',
  });
  const { device, materials } = stage;

  const archetypes = registry.archetypes;
  const decorCases = registry.decorations.flatMap((module) => module.fits.map((kind) => ({ module, kind })));
  const width = Math.max((FLOOR_COLUMNS.length - 1) * COLUMN_SPACING, (decorCases.length - 1) * DECOR_SPACING);
  const decorRowZ = archetypes.length * ROW_SPACING;
  const center = new Vec3(width / 2, 3, decorRowZ / 2);

  const groundBoxes: Box[] = [box(center.x, -0.1, center.z, width + 30, 0.2, decorRowZ + 30, 'stone')];
  stage.app.root.addChild(boxesToEntity(device, groundBoxes, () => materials.ground('plaza'), 'ground'));

  // Labels are DOM elements placed over the canvas each frame.
  const labelLayer = document.createElement('div');
  labelLayer.className = 'gallery-labels';
  document.body.appendChild(labelLayer);
  const labels: Label[] = [];
  const addLabel = (text: string, x: number, y: number, z: number) => {
    const element = document.createElement('div');
    element.className = 'gallery-label';
    element.textContent = text;
    labelLayer.appendChild(element);
    labels.push({ element, position: new Vec3(x, y, z) });
  };

  const content = new Entity('gallery-content');
  stage.app.root.addChild(content);
  const build = (detail: DetailLevel) => {
    for (const child of [...content.children]) child.destroy();
    labelLayer.replaceChildren();
    labels.length = 0;
    archetypes.forEach((module, row) => {
      const z = row * ROW_SPACING;
      FLOOR_COLUMNS.forEach((floors, column) => {
        const descriptor = galleryDescriptor(module.id, floors);
        const blueprint = buildBlueprint(descriptor, detail);
        const x = column * COLUMN_SPACING;
        const signBox = blueprint.overlay.find((b) => b.material === 'sign');
        const sign = signBox
          ? materials.signMaterial(descriptor.title, descriptor.accentIndex, signBox.w, signBox.h, column)
          : undefined;
        const entity = boxesToEntity(
          device,
          offset(allBoxes(blueprint), x, z),
          materials.lookup(descriptor.paletteIndex, descriptor.accentIndex, sign),
          `${module.id}-${floors}`,
          { ...BUILDING_MESH_OPTIONS, seed: descriptor.decorSeed },
        );
        content.addChild(entity);
        addLabel(`${module.id} · ${floors}F`, x, 0, z + 2.4);
      });
    });
    decorCases.forEach(({ module, kind }, index) => {
      const x = index * DECOR_SPACING;
      const slot = sampleSlot(kind);
      const boxes: Box[] = [box(0, 0.8, 0, 2.4, 1.6, 2.4, 'wall')];
      boxes.push(...module.place(mulberry32(fnv1a32(`${module.id}:${kind}`)), slot));
      const entity = boxesToEntity(
        device,
        offset(boxes, x, decorRowZ),
        materials.lookup(0, index % 5),
        module.id,
        BUILDING_MESH_OPTIONS,
      );
      content.addChild(entity);
      // Alternate label rows so neighboring labels do not overlap at the default yaw.
      addLabel(`${module.id} / ${kind}`, x, 0, decorRowZ + (index % 2 === 0 ? 2.4 : 5));
    });
    stage.materialsDirty = true;
  };
  let detail: DetailLevel = 'high';
  build(detail);

  const rig = new CameraRig(stage.camera, canvas, {
    minDistance: 6,
    maxDistance: 400,
    initial: { target: center, yaw: 35, pitch: 30, distance: Math.max(90, width * 3) },
  });
  rig.onViewChanged = () => {
    stage.viewDistance = rig.current.distance;
    stage.markViewChanged();
  };
  stage.viewDistance = rig.current.distance;

  createDebugPanel(stage, {
    actions: [
      {
        label: 'Detail: High/Low',
        run: () => {
          detail = detail === 'high' ? 'low' : 'high';
          build(detail);
        },
      },
      { label: 'City', run: () => (window.location.search = '') },
    ],
  });

  const screen = new Vec3();
  stage.onUpdate((dt) => {
    rig.update(dt);
    const cameraComponent = stage.camera.camera;
    if (!cameraComponent) return;
    for (const label of labels) {
      cameraComponent.worldToScreen(label.position, screen);
      const visible = screen.z > 0;
      label.element.style.display = visible ? 'block' : 'none';
      label.element.style.transform = `translate(${screen.x}px, ${screen.y}px) translate(-50%, 0)`;
    }
  });
  return { deviceType: stage.deviceType };
}
