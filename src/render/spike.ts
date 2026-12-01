/**
 * Visual spike (implementation plan Task 4): one cozy city block with kit
 * buildings, time of day, weather, quality tiers, and the camera rig.
 *
 * URL parameters, for review and screenshots:
 * - `time` = morning | midday | dusk | night (default dusk)
 * - `weather` = clear | rain (default clear)
 * - `quality` = high | low (default high)
 * - `view` = overview | lane | street, or `focus` = building index (0..14)
 * - `ui=0` hides the debug panel
 */
import { BoundingBox, Entity, Vec3 } from 'playcanvas';
import { createDebugPanel } from '../ui/debugPanel';
import { SpikeBlock } from './block';
import type { BuildingView } from './block';
import { CameraRig } from './cameraRig';
import type { CameraState } from './cameraRig';
import { TIMES_OF_DAY, WEATHERS } from './environment';
import type { TimeOfDay, Weather } from './environment';
import { BLOCK_X, BLOCK_Z, PLATE } from './layout';
import { Rain } from './rain';
import { Stage } from './stage';
import type { Quality } from './stage';

const CENTER = new Vec3(BLOCK_X / 2, 0, BLOCK_Z / 2);

const VIEWS: Record<string, CameraState> = {
  overview: { target: CENTER.clone(), yaw: 35, pitch: 38, distance: 95 },
  lane: { target: new Vec3(BLOCK_X / 2, 1.5, BLOCK_Z / 2), yaw: 70, pitch: 24, distance: 34 },
  street: { target: new Vec3(BLOCK_X / 2, 1, BLOCK_Z + 2), yaw: 15, pitch: 22, distance: 40 },
};

/** Camera state for a balcony-height view of a building's facade from across the street. */
export function facadeView(view: BuildingView): CameraState {
  const { placement, descriptor, origin } = view;
  const frontOffset = descriptor.footprintDepth * 2;
  const y = PLATE + Math.min(view.height * 0.45, 3.6);
  return {
    target: new Vec3(origin.x + placement.x, y, origin.z + placement.z + placement.front.z * frontOffset),
    yaw: placement.facing === 'south' ? 0 : 180,
    pitch: 10,
    distance: 8,
  };
}

function param<T extends string>(params: URLSearchParams, name: string, allowed: readonly T[], fallback: T): T {
  const value = params.get(name);
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export async function createSpike(canvas: HTMLCanvasElement): Promise<{ deviceType: string }> {
  const params = new URLSearchParams(window.location.search);
  const time = param<TimeOfDay>(params, 'time', TIMES_OF_DAY, 'dusk');
  const weather = param<Weather>(params, 'weather', WEATHERS, 'clear');
  const quality = param<Quality>(params, 'quality', ['high', 'low'], 'high');

  const stage = await Stage.create(canvas, { time, weather, quality });
  const block = new SpikeBlock(stage);
  // The block is static: one shadow map fitted to its buildings, plus a margin
  // for street lamps and trees, renders only when the sun moves.
  const casters = new BoundingBox();
  block.buildings.forEach((b, i) => (i === 0 ? casters.copy(b.bounds) : casters.add(b.bounds)));
  casters.halfExtents.x += 2;
  casters.halfExtents.z += 2;
  stage.setShadowCasterBounds(casters);
  const rain = new Rain(stage, 2200);

  const rig = new CameraRig(stage.camera, canvas, {
    minDistance: 6,
    maxDistance: 220,
    initial: VIEWS.overview!,
  });
  const focus = Number(params.get('focus'));
  const named = VIEWS[params.get('view') ?? ''];
  if (params.has('focus') && block.buildings[focus]) rig.jumpTo(facadeView(block.buildings[focus]!));
  else if (named) rig.jumpTo(named);

  rig.onTap = (x, y) => {
    const view = block.pick(x, y);
    if (view) rig.flyTo(facadeView(view));
  };
  rig.onViewChanged = () => {
    stage.setFocus(rig.current.target, rig.current.distance);
    stage.markViewChanged();
  };
  stage.setFocus(rig.current.target, rig.current.distance);

  stage.onUpdate((dt) => {
    rig.update(dt);
    stage.setFocus(rig.current.target, rig.current.distance);
    block.update(rig.current.distance);
    rain.update(dt, rig.current.target.x, rig.current.target.z, rig.current.distance);
  });

  const countMeshes = () => {
    let n = 0;
    stage.app.root.forEach((node) => {
      if (node instanceof Entity && node.enabled && node.render?.enabled) n += node.render.meshInstances.length;
    });
    return n;
  };
  let meshCount = 0;
  let meshAge = 99;
  if (params.get('ui') !== '0') {
    createDebugPanel(stage, {
      info: () => {
        meshAge++;
        if (meshAge > 4) {
          meshCount = countMeshes();
          meshAge = 0;
        }
        const lights = stage.lamps.activeRealLights();
        return `${meshCount} meshes · ${lights}/${stage.lamps.budget} lights · ${stage.lamps.size} lamps`;
      },
      actions: [
        { label: 'Overview', run: () => rig.flyTo(VIEWS.overview!) },
        { label: 'Lane', run: () => rig.flyTo(VIEWS.lane!) },
        { label: 'Gallery', run: () => (window.location.search = '?gallery') },
      ],
    });
  }

  // Hook for automated screenshots and FPS runs (see docs/visual-spike/README.md).
  (window as unknown as { nocitySpike: unknown }).nocitySpike = {
    stage,
    block,
    rig,
    views: VIEWS,
    facadeView,
    meshes: countMeshes,
  };
  return { deviceType: stage.deviceType };
}
