/**
 * Optional scene-wide environment atlas for the atmosphere candidate
 * (`place-visual` 5.41, decision #61).
 *
 * The candidate installs one checked-in, prefiltered RGBP atlas on
 * `scene.envAtlas`. That is the same resource the engine's material options
 * consume for image-based ambient and reflections, so the scene gains a light
 * environment without a cube map per material, a renderer pass, a shader
 * override or a runtime graphics-device prefilter.
 *
 * The engine's own atlas authoring helpers allocate offscreen colour targets.
 * They are deliberately not called here: this module only uploads bytes that
 * were authored offline by `environmentAtlasData.ts`.
 *
 * ## Ownership and fallback
 *
 * The candidate owns exactly one texture and one scene property. `dispose()`
 * restores the `envAtlas` value that was present before the attach (normally
 * `null`) and destroys only the texture it created. A second `dispose()` is a
 * no-op. If anything prevents a safe attach — the data is corrupt, texture
 * creation fails, a prior prefiltered environment or a visible sky mesh is in
 * use, or the scene rejects the value — the function returns a `blocked`
 * result and leaves the scene untouched. The caller then keeps the shipped
 * no-atlas path.
 *
 * The visible authored sky in the production scene is geometry using its own
 * materials, not an engine skybox; this module never sets `scene.skybox` and
 * refuses to attach when an engine sky mesh is present, so the authored sky is
 * preserved.
 */
import {
  ADDRESS_CLAMP_TO_EDGE,
  FILTER_LINEAR,
  PIXELFORMAT_RGBA8,
  TEXTUREPROJECTION_EQUIRECT,
  TEXTURETYPE_RGBP,
  Texture,
} from 'playcanvas';
import type { GraphicsDevice } from 'playcanvas';
import { ENVIRONMENT_ATLAS_SIZE, environmentAtlasBytes, validateEnvironmentAtlasData } from './environmentAtlasData';
import type { CandidateAtlasLight } from './environmentAtlasData';

/**
 * The part of `Stage` this candidate touches. `Stage` satisfies it
 * structurally, and a test can provide a tiny scene double.
 */
export interface CandidateAtlasScene {
  envAtlas: Texture | null;
  readonly prefilteredCubemaps?: readonly Texture[];
  readonly sky?: { readonly skyMesh?: unknown | null } | null;
}

export interface CandidateAtlasStage {
  readonly device: GraphicsDevice;
  readonly app: { readonly scene: CandidateAtlasScene };
}

/** Plain `Texture` options with the native atlas encoding. */
export interface CandidateAtlasTextureOptions {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly format: typeof PIXELFORMAT_RGBA8;
  readonly type: typeof TEXTURETYPE_RGBP;
  readonly projection: typeof TEXTUREPROJECTION_EQUIRECT;
  readonly mipmaps: false;
  readonly addressU: typeof ADDRESS_CLAMP_TO_EDGE;
  readonly addressV: typeof ADDRESS_CLAMP_TO_EDGE;
  readonly minFilter: typeof FILTER_LINEAR;
  readonly magFilter: typeof FILTER_LINEAR;
  readonly levels: [Uint8Array];
}

/**
 * The exact options handed to `Texture`. Keeping this pure lets the format be
 * checked without a graphics device.
 */
export function candidateAtlasTextureOptions(
  data: Uint8Array,
  light: CandidateAtlasLight,
): CandidateAtlasTextureOptions {
  return {
    name: `city2-candidate-environment-atlas-${light}`,
    width: ENVIRONMENT_ATLAS_SIZE,
    height: ENVIRONMENT_ATLAS_SIZE,
    format: PIXELFORMAT_RGBA8,
    type: TEXTURETYPE_RGBP,
    projection: TEXTUREPROJECTION_EQUIRECT,
    mipmaps: false,
    addressU: ADDRESS_CLAMP_TO_EDGE,
    addressV: ADDRESS_CLAMP_TO_EDGE,
    minFilter: FILTER_LINEAR,
    magFilter: FILTER_LINEAR,
    levels: [data],
  };
}

/** Upload the checked-in bytes as one texture. No offscreen target is created. */
export function createCandidateAtlasTexture(
  device: GraphicsDevice,
  data: Uint8Array,
  light: CandidateAtlasLight,
): Texture {
  return new Texture(device, candidateAtlasTextureOptions(data, light));
}

export interface CandidateAtlasAttached {
  readonly status: 'attached';
  readonly light: CandidateAtlasLight;
  readonly texture: Texture;
  dispose(): void;
}

export interface CandidateAtlasBlocked {
  readonly status: 'blocked';
  readonly reason: string;
}

export type CandidateAtlasResult = CandidateAtlasAttached | CandidateAtlasBlocked;

export interface CandidateAtlasAttachOptions {
  /**
   * Test/alternate upload seam. Production leaves it unset and gets a normal
   * PlayCanvas `Texture`; neither path allocates a render target.
   */
  readonly createTexture?: (device: GraphicsDevice, data: Uint8Array, light: CandidateAtlasLight) => Texture;
}

/** Textures created by this module, so a double attach cannot orphan a prior one. */
const ownedTextures = new WeakSet<Texture>();

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Why an attach would disturb state this candidate does not own.
 *
 * `envAtlas` itself may be replaced and restored. A non-empty prefiltered
 * cubemap set is different: assigning `envAtlas` makes the engine destroy its
 * internal atlas, so it cannot be restored. A live engine sky mesh would be
 * reset by the same setter and would then show the atlas as visible sky.
 */
export function candidateAtlasBlockReason(scene: CandidateAtlasScene): string | null {
  if (scene.envAtlas !== null && ownedTextures.has(scene.envAtlas)) return 'already-attached';
  if ((scene.prefilteredCubemaps?.length ?? 0) > 0) return 'prior-prefiltered-environment';
  if (scene.sky?.skyMesh) return 'visible-sky-mesh';
  return null;
}

/**
 * Attach the candidate atlas in `light`, or return an explicit no-atlas blocker.
 *
 * The returned handle is the only disposer. Callers must call `dispose()` once
 * when the candidate is removed; it restores the previous scene atlas and
 * releases the owned texture.
 */
export function attachCandidateEnvironmentAtlas(
  stage: CandidateAtlasStage,
  light: CandidateAtlasLight,
  options: CandidateAtlasAttachOptions = {},
): CandidateAtlasResult {
  if (light !== 'warm' && light !== 'neutral') {
    return { status: 'blocked', reason: 'unknown-light' };
  }

  const scene = stage.app.scene;
  const block = candidateAtlasBlockReason(scene);
  if (block !== null) return { status: 'blocked', reason: block };

  let data: Uint8Array;
  try {
    data = environmentAtlasBytes(light);
  } catch (error) {
    return { status: 'blocked', reason: `atlas-data-unavailable: ${message(error)}` };
  }

  const validation = validateEnvironmentAtlasData(data);
  if (!validation.ok) {
    return { status: 'blocked', reason: `invalid-atlas: ${validation.reason ?? 'unknown'}` };
  }

  let texture: Texture;
  try {
    const create = options.createTexture ?? createCandidateAtlasTexture;
    texture = create(stage.device, data, light);
  } catch (error) {
    return { status: 'blocked', reason: `texture-unavailable: ${message(error)}` };
  }

  ownedTextures.add(texture);
  const previous = scene.envAtlas;
  try {
    scene.envAtlas = texture;
  } catch (error) {
    try {
      if (scene.envAtlas === texture) scene.envAtlas = previous;
    } catch {
      // Leave the scene alone; the caller still gets the no-atlas fallback.
    }
    ownedTextures.delete(texture);
    texture.destroy();
    return { status: 'blocked', reason: `environment-unavailable: ${message(error)}` };
  }

  let disposed = false;
  return {
    status: 'attached',
    light,
    texture,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (scene.envAtlas === texture) {
        try {
          scene.envAtlas = previous;
        } catch {
          // The candidate can no longer own the scene state; release the
          // texture anyway so the failure does not leak it.
        }
      }
      ownedTextures.delete(texture);
      texture.destroy();
    },
  };
}
