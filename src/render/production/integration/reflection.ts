/**
 * Cheap planar reflection for the production canal water.
 *
 * The owner allows exactly one off-screen colour render target for the water. It
 * is a reduced-resolution, non-MSAA, sRGB target rendered by a camera mirrored
 * about the canal plane. `StandardMaterial` already understands a
 * `planarReflectionMap` plus `planarReflectionMatrix`; its built-in
 * `reflectionPlanar` chunk projects the surface into that texture with
 * `getGrabScreenPos`, so this module owns the mirror pass only and never adds a
 * custom shader.
 *
 * Cost levers, in order of importance:
 * - the reflection pass is frozen while the camera is static;
 * - while moving it runs at most once per `WATER_REFLECTION_INTERVAL` frames,
 *   and never twice in one frame;
 * - a light/preset change forces one fresh pass;
 * - the target is capped at 512 x 256 and half the canvas, whichever is
 *   smaller, and has no depth texture, mipmaps, or MSAA.
 *
 * Water and the sky enclosure are moved to a scene-owned exclusion layer that
 * the reflection camera does not render, so the water never samples the texture
 * it is rendering into and the enclosure cannot fill the mirror with its own
 * gradient. The main camera keeps rendering both through that layer.
 *
 * Everything here is scene-owned: no shared Stage default, no other render
 * target, and no post-processing chain is touched. If the target cannot be
 * created, or the WebGL2 context is lost, the material is switched back to the
 * shipped water and the failure is logged once.
 */
import {
  ADDRESS_CLAMP_TO_EDGE,
  Entity,
  FILTER_LINEAR,
  GAMMA_SRGB,
  LAYERID_IMMEDIATE,
  LAYERID_WORLD,
  Layer,
  Mat4,
  PIXELFORMAT_SRGBA8,
  Plane,
  RenderTarget,
  Texture,
  TONEMAP_LINEAR,
  Vec3,
} from 'playcanvas';
import type { AppBase, Color, GraphicsDevice, StandardMaterial } from 'playcanvas';
import { bindWaterReflection, clearWaterReflection, updateWaterReflectionMatrix } from './water';

/** `?water=reflect` opts in; absent, `off`, or anything else keeps the shipped material. */
export type WaterReflectionFlag = 'reflect' | 'off';

export function waterFlagFrom(params: URLSearchParams): WaterReflectionFlag {
  return params.get('water') === 'reflect' ? 'reflect' : 'off';
}

/** Update cadence for a moving camera. Static frames are frozen entirely. */
export const WATER_REFLECTION_INTERVAL = 3;

/** Fallback water plane for the production plan; the live plan value is passed in. */
export const WATER_PLANE_Y = -1.15;

/** Target caps: at most 512 x 256, and never more than half the canvas. */
export const WATER_REFLECTION_MAX_WIDTH = 512;
export const WATER_REFLECTION_MAX_HEIGHT = 256;

/** Mirrored geometry closer than this to the plane is kept, hiding the waterline seam. */
const CLIP_BIAS = 0.05;

/** Reduction from the canvas to the reflection target, preserving the canvas aspect. */
export interface ReflectionTargetSize {
  readonly width: number;
  readonly height: number;
}

/**
 * Pick the reflection target size. The scale is the tightest of the 512 x 256
 * cap, half the canvas, and the device texture limit, so the aspect ratio always
 * matches the canvas and the screen-space projection stays aligned.
 */
export function reflectionTargetSize(
  canvasWidth: number,
  canvasHeight: number,
  maxTextureSize: number,
): ReflectionTargetSize {
  if (!(Number.isFinite(canvasWidth) && canvasWidth > 0 && Number.isFinite(canvasHeight) && canvasHeight > 0)) {
    return { width: 1, height: 1 };
  }
  const width = canvasWidth;
  const height = canvasHeight;
  const maxSize = Number.isFinite(maxTextureSize) && maxTextureSize > 0 ? maxTextureSize : 1;
  const scale = Math.min(
    1,
    0.5,
    WATER_REFLECTION_MAX_WIDTH / width,
    WATER_REFLECTION_MAX_HEIGHT / height,
    maxSize / width,
    maxSize / height,
  );
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

/**
 * Mirror matrix for the horizontal water plane at `waterY`.
 *
 * The engine's `setReflection` expects the plane normal and the plane distance
 * of `n . x + distance = 0`; for `(0, 1, 0)` and a point at `waterY` that
 * distance is `-waterY`, which reflects `y` to `2 * waterY - y`.
 */
export function reflectionMirrorMatrix(waterY: number): Mat4 {
  const plane = new Plane().setFromPointNormal(new Vec3(0, waterY, 0), new Vec3(0, 1, 0));
  return new Mat4().setReflection(plane.normal, plane.distance);
}

/** Camera state the policy compares; position and rotation are world-space. */
export interface ReflectionPose {
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number, number];
  readonly fov: number;
}

 export interface ReflectionUpdate {
  readonly frame: number;
  readonly pose: ReflectionPose;
  /** Light and preset signature: a change forces one fresh pass. */
  readonly signature: string;
}

export interface ReflectionHistory {
  readonly lastRenderFrame: number | null;
  readonly lastPose: ReflectionPose | null;
  readonly lastSignature: string | null;
}

const EPSILON = 1e-6;

function posesEqual(a: ReflectionPose, b: ReflectionPose): boolean {
  if (Math.abs(a.fov - b.fov) > EPSILON) return false;
  for (let i = 0; i < 3; i++) {
    if (Math.abs((a.position[i] ?? 0) - (b.position[i] ?? 0)) > EPSILON) return false;
  }
  for (let i = 0; i < 4; i++) {
    if (Math.abs((a.rotation[i] ?? 0) - (b.rotation[i] ?? 0)) > EPSILON) return false;
  }
  return true;
}

/**
 * Whether the reflection should render into its target on this frame.
 *
 * - never twice in one frame;
 * - frozen when neither the pose nor the light/preset signature changed;
 * - a light/preset change renders immediately (but still at most once per frame);
 * - a camera move renders only after at least `interval` frames since the last
 *   pass, which is the main cost lever while orbiting.
 */
export function reflectionDue(
  history: ReflectionHistory,
  next: ReflectionUpdate,
  interval: number = WATER_REFLECTION_INTERVAL,
): boolean {
  if (history.lastRenderFrame !== null && history.lastRenderFrame >= next.frame) return false;

  const first = history.lastRenderFrame === null;
  const poseChanged = first || history.lastPose === null || !posesEqual(history.lastPose, next.pose);
  const signatureChanged = first || history.lastSignature !== next.signature;
  if (!poseChanged && !signatureChanged) return false;
  if (first || signatureChanged) return true;
  return next.frame - (history.lastRenderFrame as number) >= interval;
}

// ---------------------------------------------------------------------------
// Mirror pass
// ---------------------------------------------------------------------------

export interface WaterReflectionOptions {
  readonly app: AppBase;
  readonly device: GraphicsDevice;
  readonly sceneCamera: Entity;
  /** World-space canal water plane. */
  readonly waterY: number;
  /** Background of the mirror; the main clear colour is a good choice. */
  readonly clearColor: Color;
  readonly material: StandardMaterial;
  /** Light/preset signature; a change forces a fresh pass. */
  readonly signature: string;
  /** Water and sky meshes moved off the reflection camera's layer. */
  readonly exclude: readonly Entity[];
}

export interface WaterReflection {
  /** The reflection texture, or null after a failed target creation. */
  readonly texture: Texture | null;
  /** Scene-owned layer id that keeps `exclude` out of the mirror pass. */
  readonly layerId: number;
  update(): void;
  dispose(): void;
}

interface TargetState {
  texture: Texture;
  renderTarget: RenderTarget;
  width: number;
  height: number;
}

export function createWaterReflection(options: WaterReflectionOptions): WaterReflection {
  const { app, device, sceneCamera, material } = options;
  const scene = app.scene;

  // The exclusion layer sits just before Immediate so the main camera's
  // CameraFrame scene pass still renders it (that pass stops at Immediate).
  const exclusionLayer = new Layer({ name: 'water-reflection-exclude' });
  const immediate = scene.layers.getLayerById(LAYERID_IMMEDIATE);
  const opaqueIndex = immediate ? scene.layers.getOpaqueIndex(immediate) : -1;
  scene.layers.insert(exclusionLayer, opaqueIndex >= 0 ? opaqueIndex : scene.layers.layerList.length);

  for (const entity of options.exclude) {
    if (entity.render) entity.render.layers = [exclusionLayer.id];
  }

  const mainCamera = sceneCamera.camera;
  if (mainCamera && !mainCamera.layers.includes(exclusionLayer.id)) {
    mainCamera.layers = [...mainCamera.layers, exclusionLayer.id];
  }

  const mirrorEntity = new Entity('water-reflection-camera');
  const mirrorCamera = mirrorEntity.addComponent('camera', {
    layers: [LAYERID_WORLD],
    priority: -1,
    clearColor: options.clearColor,
    clearColorBuffer: true,
    nearClip: 0.1,
    farClip: 200,
    toneMapping: TONEMAP_LINEAR,
    gammaCorrection: GAMMA_SRGB,
  });
  if (!mirrorCamera) throw new Error('camera component system is unavailable');
  const camera = mirrorCamera;
  mirrorEntity.enabled = false;
  app.root.addChild(mirrorEntity);

  let target: TargetState | null = null;
  let failed = false;
  let disposed = false;
  let frame = 0;
  let history: ReflectionHistory = { lastRenderFrame: null, lastPose: null, lastSignature: null };

  // Reused to keep the per-pass allocation at zero.
  const mirror = new Mat4();
  const plane = new Plane();
  const reflectedPosition = new Vec3();
  const reflectedTarget = new Vec3();
  const projection = new Mat4();
  const view = new Mat4();
  const viewProjection = new Mat4();
  const viewSpaceClipPlane = new Float64Array(4);

  function fail(reason: unknown): void {
    if (failed) return;
    failed = true;
    mirrorEntity.enabled = false;
    clearWaterReflection(material);
    console.warn(`city2: water reflection disabled; keeping the shipped water material (${String(reason)})`);
  }

  const onDeviceLost = (): void => fail('WebGL2 context lost');
  device.on('devicelost', onDeviceLost);

  function ensureTarget(): TargetState {
    const size = reflectionTargetSize(device.width, device.height, device.maxTextureSize);
    if (target !== null && target.width === size.width && target.height === size.height) return target;

    const texture = new Texture(device, {
      name: 'city2-water-reflection',
      width: size.width,
      height: size.height,
      format: PIXELFORMAT_SRGBA8,
      mipmaps: false,
      addressU: ADDRESS_CLAMP_TO_EDGE,
      addressV: ADDRESS_CLAMP_TO_EDGE,
      minFilter: FILTER_LINEAR,
      magFilter: FILTER_LINEAR,
    });
    const renderTarget = new RenderTarget({ colorBuffer: texture, depth: true });
    const previous = target;
    target = { texture, renderTarget, width: size.width, height: size.height };

    camera.renderTarget = renderTarget;
    bindWaterReflection(material, texture);

    // Old attachments are no longer referenced by the camera or the material.
    if (previous !== null) {
      previous.renderTarget.destroy();
      previous.texture.destroy();
    }
    return target;
  }

  function updateClipPlane(): void {
    // Keep the world above the plane: shift the clip plane down by the bias.
    const nx = 0;
    const ny = 1;
    const nz = 0;
    const pointY = options.waterY - CLIP_BIAS;
    const distance = -ny * pointY;

    const world = mirrorEntity.getWorldTransform().data;
    const [w0, w1, w2, w4, w5, w6, w8, w9, w10, w12, w13, w14] = [
      world[0] ?? 0,
      world[1] ?? 0,
      world[2] ?? 0,
      world[4] ?? 0,
      world[5] ?? 0,
      world[6] ?? 0,
      world[8] ?? 0,
      world[9] ?? 0,
      world[10] ?? 0,
      world[12] ?? 0,
      world[13] ?? 0,
      world[14] ?? 0,
    ];
    viewSpaceClipPlane[0] = w0 * nx + w1 * ny + w2 * nz;
    viewSpaceClipPlane[1] = w4 * nx + w5 * ny + w6 * nz;
    viewSpaceClipPlane[2] = w8 * nx + w9 * ny + w10 * nz;
    viewSpaceClipPlane[3] = w12 * nx + w13 * ny + w14 * nz + distance;

    // The technique needs the camera on the negative side of the plane.
    if ((viewSpaceClipPlane[3] ?? 0) > 0) {
      for (let i = 0; i < 4; i++) viewSpaceClipPlane[i] = -(viewSpaceClipPlane[i] ?? 0);
    }
  }

  function computeProjection(projMat: Mat4): void {
    const aspect = target === null ? 1 : target.width / target.height;
    projMat.setPerspective(
      camera.fov,
      aspect,
      camera.nearClip,
      camera.farClip,
      camera.horizontalFov,
    );

    const cx = viewSpaceClipPlane[0] ?? 0;
    const cy = viewSpaceClipPlane[1] ?? 0;
    const cz = viewSpaceClipPlane[2] ?? 1;
    const cw = viewSpaceClipPlane[3] ?? 0;

    const m = projMat.data;
    const qx = (Math.sign(cx) + (m[8] ?? 0)) / (m[0] ?? 1);
    const qy = (Math.sign(cy) + (m[9] ?? 0)) / (m[5] ?? 1);
    const qz = -1;
    const qw = (1 + (m[10] ?? 0)) / (m[14] ?? 1);
    const s = 2 / (cx * qx + cy * qy + cz * qz + cw * qw);
    m[2] = cx * s;
    m[6] = cy * s;
    m[10] = cz * s + 1;
    m[14] = cw * s;
  }

  camera.calculateProjection = (projMat) => computeProjection(projMat);

  function readPose(): ReflectionPose {
    const position = sceneCamera.getPosition();
    const rotation = sceneCamera.getRotation();
    return {
      position: [position.x, position.y, position.z],
      rotation: [rotation.x, rotation.y, rotation.z, rotation.w],
      fov: sceneCamera.camera?.fov ?? 0,
    };
  }

  function updateMirrorCamera(): void {
    const sceneCameraComponent = sceneCamera.camera;
    if (!sceneCameraComponent) return;

    plane.setFromPointNormal(new Vec3(0, options.waterY, 0), new Vec3(0, 1, 0));
    mirror.setReflection(plane.normal, plane.distance);

    const position = sceneCamera.getPosition();
    reflectedPosition.copy(position);
    mirror.transformPoint(position, reflectedPosition);
    reflectedTarget.copy(position).add(sceneCamera.forward);
    mirror.transformPoint(reflectedTarget, reflectedTarget);
    mirrorEntity.setPosition(reflectedPosition);
    mirrorEntity.lookAt(reflectedTarget);

    camera.fov = sceneCameraComponent.fov;
    camera.nearClip = sceneCameraComponent.nearClip;
    camera.farClip = sceneCameraComponent.farClip;

    updateClipPlane();
    computeProjection(projection);
    view.copy(mirrorEntity.getWorldTransform()).invert();
    viewProjection.mul2(projection, view);
  }

  function update(): void {
    if (failed || disposed) return;
    const currentFrame = frame++;
    const pose = readPose();
    if (!reflectionDue(history, { frame: currentFrame, pose, signature: options.signature })) {
      if (mirrorEntity.enabled) mirrorEntity.enabled = false;
      return;
    }
    try {
      ensureTarget();
      updateMirrorCamera();
      updateWaterReflectionMatrix(material, viewProjection);
      history = { lastRenderFrame: currentFrame, lastPose: pose, lastSignature: options.signature };
      mirrorEntity.enabled = true;
    } catch (error) {
      fail(error);
    }
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    device.off('devicelost', onDeviceLost);
    mirrorEntity.enabled = false;
    mirrorEntity.destroy();
    clearWaterReflection(material);
    if (target !== null) {
      target.renderTarget.destroy();
      target.texture.destroy();
      target = null;
    }
    for (const entity of options.exclude) {
      if (entity.render) entity.render.layers = [LAYERID_WORLD];
    }
    if (mainCamera) {
      const layers = mainCamera.layers.filter((id) => id !== exclusionLayer.id);
      if (layers.length !== mainCamera.layers.length) mainCamera.layers = layers;
    }
    scene.layers.remove(exclusionLayer);
  }

  return {
    get texture() {
      return target?.texture ?? null;
    },
    layerId: exclusionLayer.id,
    update,
    dispose,
  };
}
