/**
 * C2 — urban micro-slice entry.
 *
 * Boots the shared Stage at the one review camera and assembles a street slice
 * from three independently written scene modules:
 *
 *   lighting.ts     — sun/fill and the warm pools that carry the mood
 *   architecture.ts — café, two neighbours, continuous frontage
 *   environment.ts  — plaza, paving, planting, street furniture, backdrop
 *
 * The modules are discovered with an eager glob and built in that order. A
 * module that does not exist yet is simply absent, so the slice can be captured
 * at every point of integration: a partial scene renders, it does not fail.
 * A module that exists and throws is reported and skipped, so one bad sibling
 * cannot take the whole frame down.
 */
import { BoundingBox, Color, Entity, Vec3 } from 'playcanvas';
import { Stage } from '../../stage';
import { SliceBuilder } from '../cAssets';
import type { BuiltSlice, SliceMaterials } from '../cAssets';
import { loadC2Assets } from './assets';
import { CAMERA, TOPDOWN } from './contract';
import type { C2Build, C2Context, MaterialTints, SliceLight, ViewMode } from './contract';
import { cloneMaterials, createC2Materials } from './materials';
import { estimatePerf } from './perf';

export interface SliceC2Handle {
  ready: Promise<void>;
  dispose(): void;
  deviceType: string;
}

/** Build order: light first, then the buildings it falls on, then the ground. */
const SCENE_MODULES = ['./lighting.ts', './architecture.ts', './environment.ts'] as const;

/** Camera clear colour per light state; matches the C slice so the frames compare. */
function clearColor(light: SliceLight): Color {
  return light === 'warm' ? new Color(0.47, 0.42, 0.55) : new Color(0.6, 0.68, 0.76);
}

/** `?view=topdown` swaps in the plan-check camera; anything else is gameplay. */
function readView(): ViewMode {
  return new URLSearchParams(window.location.search).get('view') === 'topdown' ? 'topdown' : 'gameplay';
}

export async function createSliceC2(canvas: HTMLCanvasElement, light: SliceLight): Promise<SliceC2Handle> {
  const stage = await Stage.create(canvas, {
    time: light === 'warm' ? 'dusk' : 'midday',
    weather: 'clear',
    quality: 'high',
  });

  const view = readView();
  const pose = view === 'topdown' ? TOPDOWN : CAMERA;
  const eye = new Vec3(pose.eye[0], pose.eye[1], pose.eye[2]);
  const target = new Vec3(pose.target[0], pose.target[1], pose.target[2]);
  stage.camera.setPosition(eye);
  stage.camera.lookAt(target);
  const camera = stage.camera.camera;
  if (camera) {
    camera.fov = pose.fov;
    camera.nearClip = pose.near;
    camera.farClip = pose.far;
    camera.clearColor = clearColor(light);
  }
  // The shared sky dome renders its debug material today. The environment
  // module supplies a gradient backdrop instead, without touching the Stage.
  const sharedSky = stage.app.root.findByName('sky');
  if (sharedSky) sharedSky.enabled = false;
  const skyLayer = stage.app.scene.layers.getLayerByName('Skybox');
  if (skyLayer) skyLayer.enabled = false;
  stage.setFocus(target, eye.distance(target));
  stage.markViewChanged();

  const base = createC2Materials(stage, light);
  const root = new Entity('slice-c2');
  stage.app.root.addChild(root);

  // B's CC0 props ship with the slice. They are loaded before the scene builds
  // so modules can place clones; `null` means "keep the procedural fallback".
  const assets = await loadC2Assets(stage.app);

  let drawCalls = 0;
  let triangles = 0;

  const ctx: C2Context = {
    stage,
    light,
    materials: base,
    root,
    assets,
    builder: () => new SliceBuilder(),
    variant: (tints: MaterialTints): SliceMaterials => cloneMaterials(base, tints),
    add(built: BuiltSlice, name: string): Entity {
      built.entity.name = name;
      root.addChild(built.entity);
      drawCalls += built.drawCalls;
      triangles += built.triangles;
      return built.entity;
    },
  };

  const modules = import.meta.glob('./{lighting,architecture,environment}.ts', {
    eager: true,
  }) as Record<string, { build?: C2Build }>;
  for (const file of SCENE_MODULES) {
    const build = modules[file]?.build;
    if (!build) continue;
    try {
      build(ctx);
    } catch (error) {
      // Keep the rest of the slice visible; the capture manifest records the
      // console error so the owning worker can still see the failure.
      console.error(`slice-c2: ${file} did not build: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Fit the single sun shadow map to the whole place plan, not to the camera view.
  stage.setShadowCasterBounds(new BoundingBox(new Vec3(-27, 0, -13), new Vec3(19, 12, 12)));

  // Dynamic point lights only: the sun is part of the Stage, not the budget.
  const lights = root.findComponents('light').length;
  canvas.dataset.c2Stats = JSON.stringify(estimatePerf({ drawCalls, triangles }, lights));

  const ready = new Promise<void>((resolve) => {
    stage.app.once('frameend', () => resolve());
  });

  let disposed = false;
  return {
    ready,
    deviceType: stage.deviceType,
    dispose() {
      if (disposed) return;
      disposed = true;
      root.destroy();
      stage.app.destroy();
    },
  };
}
