/**
 * Approach B — curated CC0 assets for the café-frontage slice.
 *
 * Every file is a self-contained GLB (embedded buffers and textures) downloaded
 * from Poly Pizza, which mirrors CC0 Quaternius packs. This module is a
 * props/vegetation source only; provenance, licence, and file size are recorded
 * in `/tmp/opencode/visual-reset/feasibility-b-attribution.md`.
 *
 * No DOM, no clock, no unseeded random: this module only knows URLs and how to
 * scale a loaded model to human scale.
 */
import { BoundingBox, ContainerHandler, Entity, MaterialHandler, RenderHandler, TextureHandler } from 'playcanvas';
import type { AppBase, Asset, ContainerResource } from 'playcanvas';

export interface SliceAssetSpec {
  id: string;
  url: string;
  /** World height the model is scaled to, in metres. */
  height: number;
  /** Degrees about +y applied before the height is measured. */
  yaw: number;
}

const BASE = `${import.meta.env.BASE_URL}slice-assets/poly/`;

/**
 * The prop set. Common Tree is a true-scale broadleaf; the Quaternius lamp has
 * a readable curved arm and lens; the round table and chair read as a café
 * terrace. Approach B is a props/vegetation source only.
 */
export const SLICE_ASSETS: Record<
  'tree' | 'lamp' | 'table' | 'chair',
  SliceAssetSpec
> = {
  tree: { id: 'quaternius-common-tree', url: `${BASE}tree.glb`, height: 5.2, yaw: 18 },
  lamp: { id: 'quaternius-street-light', url: `${BASE}street-lamp.glb`, height: 3.25, yaw: 0 },
  table: { id: 'quaternius-round-table', url: `${BASE}round-table.glb`, height: 0.74, yaw: 24 },
  chair: { id: 'quaternius-chair', url: `${BASE}chair.glb`, height: 0.92, yaw: 0 },
};

export type SliceAssetKey = keyof typeof SLICE_ASSETS;

/** The Stage uses a bare `AppBase`, which registers no loaders; add the glTF set once. */
function ensureContainerHandler(app: AppBase): void {
  const loader = app.loader as unknown as {
    getHandler(type: string): unknown;
    addHandler(type: string, handler: unknown): void;
  };
  const handlers: Record<string, () => unknown> = {
    texture: () => new TextureHandler(app),
    material: () => new MaterialHandler(app),
    render: () => new RenderHandler(app),
    container: () => new ContainerHandler(app),
  };
  for (const [type, create] of Object.entries(handlers)) {
    if (!loader.getHandler(type)) loader.addHandler(type, create());
  }
}

/** Load one GLB container and instantiate its render hierarchy. */
export async function loadSliceAsset(app: AppBase, spec: SliceAssetSpec): Promise<Entity> {
  ensureContainerHandler(app);
  const asset = await new Promise<Asset>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`asset ${spec.id} timed out`)), 60_000);
    app.assets.loadFromUrl(spec.url, 'container', (error, loaded) => {
      clearTimeout(timer);
      if (error || !loaded) reject(new Error(`asset ${spec.id} failed: ${error ?? 'no asset'}`));
      else resolve(loaded);
    });
  });
  const container = asset.resource as ContainerResource;
  const entity = container.instantiateRenderEntity({ castShadows: true, receiveShadows: true });
  entity.name = spec.id;
  for (const render of entity.findComponents('render')) {
    for (const instance of render.meshInstances) {
      instance.castShadow = true;
      instance.receiveShadow = true;
    }
  }
  return entity;
}

/** World-space AABB of every mesh instance under `entity`. */
export function meshBounds(entity: Entity): BoundingBox {
  entity.syncHierarchy();
  const bounds = new BoundingBox();
  let first = true;
  for (const render of entity.findComponents('render')) {
    for (const instance of render.meshInstances) {
      if (first) {
        bounds.copy(instance.aabb);
        first = false;
      } else {
        bounds.add(instance.aabb);
      }
    }
  }
  return bounds;
}

/**
 * Scale a loaded model uniformly to `targetHeight` and return the scale and the
 * scaled local minimum-y, so the caller can stand it on a surface without
 * knowing the export's pivot. Rotation must already be applied.
 */
export function fitToHeight(entity: Entity, targetHeight: number): { scale: number; minY: number } {
  const before = meshBounds(entity);
  const rawHeight = before.halfExtents.y * 2;
  if (!(rawHeight > 1e-6)) throw new Error(`asset ${entity.name} has no measurable height`);
  const scale = targetHeight / rawHeight;
  entity.setLocalScale(scale, scale, scale);
  return { scale, minY: before.center.y - before.halfExtents.y };
}

/** Place a fitted model on `groundY` at (x, z) with a fixed yaw in degrees. */
export function placeOnGround(entity: Entity, x: number, z: number, groundY: number, yaw: number, height: number): void {
  entity.setLocalEulerAngles(0, yaw, 0);
  const fit = fitToHeight(entity, height);
  entity.setPosition(x, groundY - fit.minY * fit.scale, z);
}
