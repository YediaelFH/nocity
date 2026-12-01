/**
 * Static batching per district (render-pipeline design, "Batching", D4).
 *
 * One `BatchManager` group per district and level, `dynamic = false`,
 * `maxAabbSize = DISTRICT_BATCH_SIZE`. The engine merges every mesh of one
 * material in a group into one mesh in world space, so a district renders as
 * about one draw call per shared material (Requirement 6.3).
 *
 * How the PlayCanvas 2.24 batcher behaves, and why this module works the way
 * it does (verified against `scene/batching/*.js` and the render component):
 *
 * - `generate` and `markGroupDirty` (applied by `updateAll` in `app.render`)
 *   destroy the group's batches and build new meshes. They are for scene
 *   changes only (`markDistrictDirty`), never for a detail or tier switch.
 * - Enabling or disabling a batched entity calls `batcher.insert` or
 *   `batcher.remove`, which marks its group dirty and rebuilds it. So the
 *   detail switch never toggles batched entities.
 * - A batch is one `MeshInstance` added straight to the layers.
 *   `MeshInstance.visible` is honored by camera culling and by shadow caster
 *   culling, so the switch hides and shows the already generated batches.
 *   Regenerated batches start visible, so `sync` re-applies visibility after
 *   any rebuild, on `prerender` before the engine's own `updateAll`.
 * - The batcher merges whole render components. A render component under a
 *   group entity whose name `isUnbatched` (title signs from `boxesToEntity`
 *   with `separate: ['sign']`, blob shadows, puddles) is left out and keeps its
 *   own draw call; the switch toggles its `enabled`, which only adds it to or
 *   removes it from the layers and creates no mesh.
 * - The vertex limit is 2^32 (32-bit indices above 65,535 vertices), so a
 *   district splits only when meshes differ in layer, shader defines,
 *   parameters, shadow casting, or exceed `maxAabbSize`. Development builds log
 *   such splits.
 *
 * Both detail groups of a district exist from its first `assign`, so a switch
 * creates no mesh and compiles no shader (Requirement 5.4). A `shared` group
 * per district holds the ground and props that look the same at both detail
 * levels and is always shown; a `close-up` group holds small props shown only
 * below `CLOSE_UP_DISTANCE` (`batchPlan.ts`). With batching off
 * (`?off=batching`, or no `BatchManager` in the app), the same API toggles the
 * assigned entities instead.
 */
import type { AppBase, Batch, BatchManager, Entity, Material, MeshInstance } from 'playcanvas';
import {
  BATCH_LEVELS,
  CLOSE_UP_DISTANCE,
  DISTRICT_BATCH_SIZE,
  batchGroupName,
  detailFor,
  duplicates,
  isUnbatched,
  levelShown,
} from './batchPlan';
import type { BatchLevel, DetailLevel } from './batchPlan';
import type { TierSettings } from './tiers';

export interface DistrictBatchingOptions {
  /** Merge meshes with the app's `BatchManager`. Default true; ignored when the app has none. */
  enabled?: boolean;
  /** `maxAabbSize` of every group. Default `DISTRICT_BATCH_SIZE`. */
  maxAabbSize?: number;
  /** Log batch splits per material. Default: development builds only. */
  logSplits?: boolean;
}

interface Group {
  readonly district: string;
  /** The detail level the group belongs to, `shared` (always shown), or `close-up`. */
  readonly level: BatchLevel;
  /** `BatchManager` group id, or -1 with batching off. */
  readonly id: number;
  /** Entities assigned to the group. */
  readonly entities: Entity[];
  /** Unbatched subtrees under the assigned entities; toggled by `enabled`. */
  readonly loose: Entity[];
  /** The group's batches as of the last `sync`. */
  batches: Batch[];
  /** Visibility applied to `batches`, `loose`, or `entities`. */
  visible: boolean | undefined;
}

/** The engine's batch list per group. `getBatches` is marked private in the typings. */
function batchesOf(batcher: BatchManager, id: number): Batch[] {
  const internal = batcher as unknown as { getBatches?: (groupId: number) => Batch[] };
  if (typeof internal.getBatches !== 'function') throw new Error('BatchManager.getBatches is missing');
  return internal.getBatches(id);
}

/** `Batch.meshInstance` becomes null when the engine destroys the batch on a rebuild. */
const batchMesh = (batch: Batch): MeshInstance | null => batch.meshInstance as MeshInstance | null;

export class DistrictBatching {
  /** True when meshes are merged; false with batching switched off. */
  readonly enabled: boolean;
  private readonly batcher: BatchManager | null;
  private readonly maxAabbSize: number;
  private readonly logSplits: boolean;
  private readonly groups = new Map<string, Group>();
  private detail: DetailLevel = 'high';
  private closeUp = false;
  private readonly onPrerender = () => this.sync();

  constructor(
    private readonly app: AppBase,
    options: DistrictBatchingOptions = {},
  ) {
    const batcher: BatchManager | null = app.batcher ?? null;
    this.enabled = (options.enabled ?? true) && batcher !== null;
    this.batcher = this.enabled ? batcher : null;
    this.maxAabbSize = options.maxAabbSize ?? DISTRICT_BATCH_SIZE;
    this.logSplits = options.logSplits ?? import.meta.env.DEV;
    // Registered after the app's own first-batch handler, before `render` calls `updateAll`.
    app.on('prerender', this.onPrerender);
  }

  /** The detail level currently shown. */
  get currentDetail(): DetailLevel {
    return this.detail;
  }

  /** The districts with batch groups, in creation order. */
  get districts(): string[] {
    return [...new Set([...this.groups.values()].map((g) => g.district))];
  }

  /**
   * The `BatchManager` group id of a district and level, or -1 with batching
   * off. Creates all groups of the district on first use.
   */
  groupFor(district: string, level: BatchLevel): number {
    return this.ensureDistrict(district).get(level)!.id;
  }

  /**
   * Puts an entity's meshes into the batch group of its district and level
   * (a detail level, or `shared` for meshes shown at both). Every render
   * component in the subtree joins, except subtrees whose
   * name `isUnbatched`. Call it before or after the entity enters the scene;
   * the group is rebuilt on the next frame.
   */
  assign(entity: Entity, district: string, level: BatchLevel): void {
    const group = this.ensureDistrict(district).get(level)!;
    group.entities.push(entity);
    if (this.enabled) {
      const visit = (node: Entity) => {
        if (isUnbatched(node.name)) {
          // The whole subtree keeps its draw calls; `enabled` switches it with the group.
          group.loose.push(node);
          return;
        }
        if (node.render) node.render.batchGroupId = group.id;
        for (const child of node.children) visit(child as Entity);
      };
      visit(entity);
    }
    this.applyVisibility(group, this.shows(group), true);
  }

  /** Shows one detail level in every district and hides the other. Creates no mesh. */
  setDetail(detail: DetailLevel): void {
    if (detail === this.detail) return;
    this.detail = detail;
    for (const group of this.groups.values()) this.applyVisibility(group, this.shows(group), false);
  }

  /** Shows or hides the close-up props of every district. Creates no mesh. */
  setCloseUp(shown: boolean): void {
    if (shown === this.closeUp) return;
    this.closeUp = shown;
    for (const group of this.groups.values()) this.applyVisibility(group, this.shows(group), false);
  }

  /** Whether close-up props are shown. */
  get closeUpShown(): boolean {
    return this.closeUp;
  }

  /**
   * Picks the detail level for the camera distance on a tier
   * (`lowDetailFromDistance`) and shows it, and shows close-up props below
   * `CLOSE_UP_DISTANCE`.
   */
  update(cameraDistance: number, tier: Pick<TierSettings, 'lowDetailFromDistance'>): void {
    this.setDetail(detailFor(tier, cameraDistance));
    this.setCloseUp(cameraDistance < CLOSE_UP_DISTANCE);
  }

  /**
   * Rebuilds a district's batches on the next frame, after buildings in it
   * were added, changed, or moved. Static batches bake world positions, so a
   * moved entity shows at its old place until this runs.
   */
  markDistrictDirty(district: string): void {
    if (!this.batcher) return;
    const groups = this.groups;
    for (const level of BATCH_LEVELS) {
      const group = groups.get(batchGroupName(district, level));
      if (group) this.batcher.markGroupDirty(group.id);
    }
  }

  /** Marks every group dirty, for example after a restored graphics device. */
  markAllDirty(): void {
    for (const district of this.districts) this.markDistrictDirty(district);
  }

  /**
   * Builds dirty groups now and hides the batches of the detail level not
   * shown. Runs on `prerender` automatically; call it directly to build
   * before the first frame (shader warm-up).
   */
  sync(): void {
    const batcher = this.batcher;
    if (!batcher) return;
    batcher.updateAll();
    for (const group of this.groups.values()) {
      const stale = group.batches.length === 0 || group.batches.some((b) => batchMesh(b) === null);
      if (!stale) continue;
      group.batches = batchesOf(batcher, group.id);
      this.applyVisibility(group, this.shows(group), true);
      if (this.logSplits) this.checkSplits(group);
    }
  }

  /** Removes the groups and the `prerender` handler. Assigned entities are left as they are. */
  destroy(): void {
    this.app.off('prerender', this.onPrerender);
    if (this.batcher) for (const group of this.groups.values()) this.batcher.removeGroup(group.id);
    this.groups.clear();
  }

  private ensureDistrict(district: string): Map<BatchLevel, Group> {
    const result = new Map<BatchLevel, Group>();
    for (const level of BATCH_LEVELS) {
      const name = batchGroupName(district, level);
      let group = this.groups.get(name);
      if (!group) {
        const id = this.batcher ? this.batcher.addGroup(name, false, this.maxAabbSize).id : -1;
        group = { district, level, id, entities: [], loose: [], batches: [], visible: undefined };
        this.groups.set(name, group);
      }
      result.set(level, group);
    }
    return result;
  }

  /** Whether a group is shown at the current detail level and close-up state. */
  private shows(group: Group): boolean {
    return levelShown(group.level, this.detail, this.closeUp);
  }

  private applyVisibility(group: Group, visible: boolean, force: boolean): void {
    if (!force && group.visible === visible) return;
    group.visible = visible;
    if (!this.enabled) {
      for (const entity of group.entities) entity.enabled = visible;
      return;
    }
    for (const batch of group.batches) {
      const mesh = batchMesh(batch);
      if (mesh) mesh.visible = visible;
    }
    for (const entity of group.loose) entity.enabled = visible;
  }

  private checkSplits(group: Group): void {
    const materials: Material[] = [];
    for (const batch of group.batches) {
      const mesh = batchMesh(batch);
      if (mesh?.material) materials.push(mesh.material);
    }
    const split = duplicates(materials);
    if (split.length > 0) {
      console.warn(
        `[batching] ${batchGroupName(group.district, group.level)} splits into more than one batch for: ` +
          split.map((m) => m.name || '(unnamed)').join(', '),
      );
    }
  }
}
