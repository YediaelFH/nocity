import {
  AppBase,
  AppOptions,
  CameraComponentSystem,
  Color,
  DEVICETYPE_WEBGL2,
  DEVICETYPE_WEBGPU,
  Entity,
  FILLMODE_FILL_WINDOW,
  LightComponentSystem,
  RESOLUTION_AUTO,
  RenderComponentSystem,
  StandardMaterial,
  TONEMAP_ACES2,
  Vec3,
  createGraphicsDevice,
} from 'playcanvas';
import { generateDescriptor } from '../core';
import type { Descriptor } from '../core';
import { allBoxes, box, buildBlueprint, registry } from '../core/kit';
import type { Box, DetailLevel, Slot, SlotKind } from '../core/kit';
import { mulberry32 } from '../core/prng';
import { fnv1a32 } from '../core/hash';
import { boxesToEntity } from './boxMesh';
import { kitMaterials } from './kitMaterials';

const MAX_PIXEL_RATIO = 2;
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
 * every decoration module in a sample slot of each kind it fits.
 */
export async function createGallery(canvas: HTMLCanvasElement): Promise<{ deviceType: string }> {
  const device = await createGraphicsDevice(canvas, {
    deviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2],
    antialias: true,
    alpha: false,
  });
  device.maxPixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);

  const options = new AppOptions();
  options.graphicsDevice = device;
  options.componentSystems = [RenderComponentSystem, CameraComponentSystem, LightComponentSystem];
  const app = new AppBase(canvas);
  app.init(options);
  app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
  app.setCanvasResolution(RESOLUTION_AUTO);
  window.addEventListener('resize', () => app.resizeCanvas());

  app.scene.ambientLight = new Color(0.35, 0.36, 0.42);
  const sun = new Entity('sun');
  sun.addComponent('light', { type: 'directional', color: new Color(1, 0.92, 0.8), intensity: 1.1 });
  sun.setEulerAngles(55, 35, 0);
  app.root.addChild(sun);

  const archetypes = registry.archetypes;
  const decorCases = registry.decorations.flatMap((module) => module.fits.map((kind) => ({ module, kind })));
  const width = Math.max((FLOOR_COLUMNS.length - 1) * COLUMN_SPACING, (decorCases.length - 1) * DECOR_SPACING);
  const decorRowZ = archetypes.length * ROW_SPACING;
  const center = new Vec3(width / 2, 7, decorRowZ / 2);

  const groundMaterial = new StandardMaterial();
  groundMaterial.diffuse = new Color(0.22, 0.22, 0.25);
  groundMaterial.update();
  const ground = new Entity('ground');
  ground.addComponent('render', { type: 'plane', material: groundMaterial });
  ground.setLocalScale(width + 20, 1, decorRowZ + 20);
  ground.setPosition(center.x, 0, center.z);
  app.root.addChild(ground);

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
  app.root.addChild(content);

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
        const entity = boxesToEntity(
          device,
          offset(allBoxes(blueprint), x, z),
          kitMaterials(descriptor.paletteIndex, descriptor.accentIndex),
          `${module.id}-${floors}`,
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
      const entity = boxesToEntity(device, offset(boxes, x, decorRowZ), kitMaterials(0, index % 5), module.id);
      content.addChild(entity);
      addLabel(`${module.id} / ${kind}`, x, 0, decorRowZ + 2.4);
    });
  };

  let detail: DetailLevel = 'high';
  build(detail);

  const toggle = document.createElement('button');
  toggle.className = 'gallery-toggle';
  toggle.type = 'button';
  const syncToggle = () => (toggle.textContent = `Detail: ${detail === 'high' ? 'High' : 'Low'}`);
  syncToggle();
  toggle.addEventListener('click', () => {
    detail = detail === 'high' ? 'low' : 'high';
    syncToggle();
    build(detail);
  });
  document.body.appendChild(toggle);

  // Orbit camera: drag to rotate, wheel or pinch to zoom.
  const camera = new Entity('camera');
  camera.addComponent('camera', {
    clearColor: new Color(0.12, 0.12, 0.15),
    fov: 20,
    nearClip: 0.5,
    farClip: 600,
    toneMapping: TONEMAP_ACES2,
  });
  app.root.addChild(camera);
  let yaw = 35;
  let pitch = 30;
  let distance = Math.max(110, width * 4);
  const placeCamera = () => {
    camera.setEulerAngles(-pitch, yaw, 0);
    const back = camera.forward.clone().mulScalar(-distance);
    camera.setPosition(center.x + back.x, center.y + back.y, center.z + back.z);
  };
  placeCamera();

  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  });
  canvas.addEventListener('pointermove', (event) => {
    const last = pointers.get(event.pointerId);
    if (!last) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      yaw -= (event.clientX - last.x) * 0.3;
      pitch = Math.min(80, Math.max(10, pitch + (event.clientY - last.y) * 0.2));
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const span = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      if (pinch > 0) distance = Math.min(400, Math.max(15, distance * (pinch / span)));
      pinch = span;
    }
    placeCamera();
  });
  const release = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    pinch = 0;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      distance = Math.min(400, Math.max(15, distance * Math.exp(event.deltaY * 0.001)));
      placeCamera();
    },
    { passive: false },
  );

  const screen = new Vec3();
  app.on('update', () => {
    const cameraComponent = camera.camera;
    if (!cameraComponent) return;
    for (const label of labels) {
      cameraComponent.worldToScreen(label.position, screen);
      const visible = screen.z > 0;
      label.element.style.display = visible ? 'block' : 'none';
      label.element.style.transform = `translate(${screen.x}px, ${screen.y}px) translate(-50%, 0)`;
    }
  });

  app.start();
  return { deviceType: device.deviceType };
}
