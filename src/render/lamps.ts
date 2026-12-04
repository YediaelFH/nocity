/**
 * Every Lamp of the city: a fixed pool of Real_Light entities handed to the
 * Lamps that matter most, and two instanced decal meshes (ground glow and rain
 * streak) that keep every other Lamp looking lit (render-pipeline design,
 * decision D1; Requirements 5.1–5.4, 3.4, 3.7).
 *
 * Selection, fades, and slot bookkeeping are pure (`lampState.ts`,
 * `lightPool.ts`); this file applies them to PlayCanvas.
 *
 * - Light entities: `maxBudget` of them (half omni, half spot) are created in
 *   the constructor and never added or destroyed afterwards. A slot without a
 *   Lamp has intensity 0, which the clustered lighting skips entirely, so an
 *   idle slot costs no GPU time. Entities stay enabled: clustered lighting
 *   keys shaders only on directional lights, so neither enabling nor dimming a
 *   local light compiles anything, and keeping them enabled also avoids
 *   re-sorting the layer light lists (Requirement 5.4).
 * - Decals: one instanced mesh per decal type, created at startup, with an
 *   additive unlit `ShaderMaterial` in GLSL and WGSL that samples the
 *   code-drawn `radialGlow` texture (Requirement 8.1). Each instance is
 *   8 floats: position xyz, size, linear rgb, strength.
 */
import {
  BLEND_ADDITIVE,
  BUFFER_DYNAMIC,
  CULLFACE_NONE,
  Color,
  Entity,
  LIGHTFALLOFF_INVERSESQUARED,
  Mesh,
  MeshInstance,
  PRIMITIVE_TRIANGLES,
  SEMANTIC_ATTR8,
  SEMANTIC_ATTR9,
  SEMANTIC_POSITION,
  ShaderMaterial,
  TYPE_FLOAT32,
  VertexBuffer,
  VertexFormat,
} from 'playcanvas';
import type { AppBase, GraphicsDevice, LightComponent, Texture } from 'playcanvas';
import type { EnvParams, Rgb } from './environment';
import {
  DECAL_FLOATS,
  FOG_HEIGHT_FALLOFF,
  LIGHT_TYPES,
  LampState,
  STREAK_INTENSITY,
  decalAnchors,
  glowIntensity,
  lampDecalStrengths,
  rgbToLinear,
  writeDecal,
} from './lampState';
import type { DecalAnchors, LightType } from './lampState';
import { POOL_HIGH } from './lightPool';
import type { Focus, LampKind } from './lightPool';

export type { LampKind } from './lightPool';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** A spot cone. Spot Lamps scatter in the volumetric fog (beacon beams, street lamp cones). */
export interface SpotSpec {
  /** Degrees, full inner cone angle as in PlayCanvas. */
  innerAngle: number;
  /** Degrees, full outer cone angle as in PlayCanvas. */
  outerAngle: number;
  /** Degrees about the world X axis; 0 points straight down, 180 straight up. */
  pitch: number;
}

export interface LampSpec {
  /** World position of the light. */
  position: Vec3Like;
  kind: LampKind;
  /** sRGB, 0..1. */
  color: Rgb;
  /** Real_Light intensity at full strength. */
  intensity: number;
  range: number;
  /** Spot lights (street lamps, beacon beams) scatter in the volumetric fog. */
  spot?: SpotSpec;
  /** Side length of each ground glow decal in world units; 0 draws no decals for this Lamp. */
  glowSize: number;
  /** World height of the surface under the Lamp that the decals lie on. Default 0. */
  groundY?: number;
  /**
   * Ground glow centers in world x and z; default one decal under `position`.
   * Extra points are decal instances only: they share the Lamp's strength and
   * weight and never take a Real_Light (a lantern string lists one per lantern).
   */
  glowPoints?: readonly { x: number; z: number }[];
  /** Strength multiplier of each glow decal, for Lamps whose decals overlap. Default 1. */
  glowScale?: number;
  /** Side length of the rain streak decal under `position`. Default `glowSize`. */
  streakSize?: number;
  /** Volumetric fog scattering multiplier of the Real_Light. Default 1. */
  scattering?: number;
}

export interface LampsOptions {
  /** The code-drawn `radialGlow` texture (`CityMaterials.textures.glow`). */
  glowTexture: Texture;
  /** Initial Real_Light_Budget. Default 16 (`POOL_HIGH`). */
  budget?: number;
  /** Number of light entities created once; the largest budget ever set. Default 16. */
  maxBudget?: number;
  /** Parent of the light and decal entities. Default `app.root`. */
  parent?: Entity;
  /** Height falloff of the fog the decals fade through. Default `FOG_HEIGHT_FALLOFF`. */
  fogHeightFalloff?: number;
}

/** Decals lie just above the ground to avoid z-fighting; streaks above the glow. */
const GLOW_LIFT = 0.015;
const STREAK_LIFT = 0.02;
/** Streak quad, in multiples of the glow size: length toward the camera, width, start behind the Lamp. */
const STREAK_LENGTH = 3;
const STREAK_WIDTH = 0.32;
const STREAK_BACK = 0.25;
const INITIAL_CAPACITY = 64;
/** Decal-only gain so warm pools read on the integrated dusk ground. */
const GLOW_GAIN = 1.2;
const STREAK_GAIN = 1.15;

const f = (v: number) => v.toFixed(4);

const VERTEX_GLSL = `
attribute vec3 vertex_position;
attribute vec4 instance_place;
attribute vec4 instance_light;
uniform mat4 matrix_viewProjection;
uniform vec3 view_position;
// x: brightness, y: fog density, z: fog height falloff
uniform vec4 uDecal;
varying vec2 vUv;
varying vec3 vColor;
const float STREAK_LENGTH = ${f(STREAK_LENGTH)};
const float STREAK_WIDTH = ${f(STREAK_WIDTH)};
const float STREAK_BACK = ${f(STREAK_BACK)};

float fogTransmittance(vec3 p) {
  float len = length(p - view_position);
  float k = max(uDecal.z, 1e-4);
  float h0 = max(p.y, 0.0);
  float h1 = max(view_position.y, 0.0);
  float dh = h1 - h0;
  float mean = abs(dh) < 1e-3 ? exp(-k * h0) : (exp(-k * h0) - exp(-k * h1)) / (k * dh);
  return exp(-max(uDecal.y, 0.0) * len * mean);
}

void main(void) {
  vec3 center = instance_place.xyz;
  float size = instance_place.w;
  #ifdef STREAK
    vec2 toCamera = view_position.xz - center.xz;
    float d = length(toCamera);
    vec2 along = d > 1e-4 ? toCamera / d : vec2(0.0, 1.0);
    vec2 across = vec2(-along.y, along.x);
    float a = (vertex_position.z + 0.5) * STREAK_LENGTH - STREAK_BACK;
    float c = vertex_position.x * STREAK_WIDTH;
    vec2 xz = center.xz + (along * a + across * c) * size;
    vec3 world = vec3(xz.x, center.y, xz.y);
  #else
    vec3 world = center + vec3(vertex_position.x, 0.0, vertex_position.z) * size;
  #endif
  gl_Position = matrix_viewProjection * vec4(world, 1.0);
  vUv = vertex_position.xz + 0.5;
  vColor = instance_light.rgb * (instance_light.a * uDecal.x * fogTransmittance(world));
}
`;

const FRAGMENT_GLSL = `
#include "gammaPS"
#include "tonemappingPS"
uniform sampler2D uGlowMap;
varying vec2 vUv;
varying vec3 vColor;

void main(void) {
  float glow = texture2D(uGlowMap, vUv).r;
  gl_FragColor = vec4(gammaCorrectOutput(toneMap(vColor * glow)), 1.0);
}
`;

const VERTEX_WGSL = `
attribute vertex_position: vec3f;
attribute instance_place: vec4f;
attribute instance_light: vec4f;
uniform matrix_viewProjection: mat4x4f;
uniform view_position: vec3f;
// x: brightness, y: fog density, z: fog height falloff
uniform uDecal: vec4f;
varying vUv: vec2f;
varying vColor: vec3f;
const STREAK_LENGTH: f32 = ${f(STREAK_LENGTH)};
const STREAK_WIDTH: f32 = ${f(STREAK_WIDTH)};
const STREAK_BACK: f32 = ${f(STREAK_BACK)};

fn fogTransmittance(p: vec3f) -> f32 {
  let len = length(p - uniform.view_position);
  let k = max(uniform.uDecal.z, 1e-4);
  let h0 = max(p.y, 0.0);
  let h1 = max(uniform.view_position.y, 0.0);
  let dh = h1 - h0;
  var mean = exp(-k * h0);
  if (abs(dh) >= 1e-3) {
    mean = (exp(-k * h0) - exp(-k * h1)) / (k * dh);
  }
  return exp(-max(uniform.uDecal.y, 0.0) * len * mean);
}

@vertex
fn vertexMain(input: VertexInput) -> VertexOutput {
  var output: VertexOutput;
  let center = input.instance_place.xyz;
  let size = input.instance_place.w;
  #ifdef STREAK
    let toCamera = uniform.view_position.xz - center.xz;
    let d = length(toCamera);
    var along = vec2f(0.0, 1.0);
    if (d > 1e-4) {
      along = toCamera / d;
    }
    let across = vec2f(-along.y, along.x);
    let a = (input.vertex_position.z + 0.5) * STREAK_LENGTH - STREAK_BACK;
    let c = input.vertex_position.x * STREAK_WIDTH;
    let xz = center.xz + (along * a + across * c) * size;
    let world = vec3f(xz.x, center.y, xz.y);
  #else
    let world = center + vec3f(input.vertex_position.x, 0.0, input.vertex_position.z) * size;
  #endif
  output.position = uniform.matrix_viewProjection * vec4f(world, 1.0);
  output.vUv = input.vertex_position.xz + vec2f(0.5);
  output.vColor = input.instance_light.rgb * (input.instance_light.a * uniform.uDecal.x * fogTransmittance(world));
  return output;
}
`;

const FRAGMENT_WGSL = `
#include "gammaPS"
#include "tonemappingPS"
var uGlowMap: texture_2d<f32>;
var uGlowMapSampler: sampler;
varying vUv: vec2f;
varying vColor: vec3f;

@fragment
fn fragmentMain(input: FragmentInput) -> FragmentOutput {
  var output: FragmentOutput;
  let glow = textureSample(uGlowMap, uGlowMapSampler, input.vUv).r;
  output.color = vec4f(gammaCorrectOutput(toneMap(input.vColor * glow)), 1.0);
  return output;
}
`;

interface Registered {
  spec: LampSpec;
  /** Linear rgb of the decals. */
  linear: [number, number, number];
  /** Decal positions and sizes, computed once in `add`. */
  anchors: DecalAnchors;
}

interface PooledLight {
  entity: Entity;
  light: LightComponent;
  /** Lamp the light was last set up for, so color and cone are set once per hand-over. */
  lamp: number | null;
  intensity: number;
}

/** One instanced decal mesh with a growable instance buffer. */
class DecalLayer {
  readonly entity: Entity;
  readonly material: ShaderMaterial;
  private readonly meshInstance: MeshInstance;
  private readonly format: VertexFormat;
  private buffer: VertexBuffer;
  private data: Float32Array;
  private capacity = INITIAL_CAPACITY;
  private count = 0;
  private changed = false;
  private readonly params = new Float32Array(4);

  constructor(
    private readonly device: GraphicsDevice,
    name: string,
    mesh: Mesh,
    glow: Texture,
    streak: boolean,
    parent: Entity,
  ) {
    this.format = new VertexFormat(device, [
      { semantic: SEMANTIC_ATTR8, components: 4, type: TYPE_FLOAT32 },
      { semantic: SEMANTIC_ATTR9, components: 4, type: TYPE_FLOAT32 },
    ]);
    this.data = new Float32Array(this.capacity * DECAL_FLOATS);
    this.buffer = new VertexBuffer(device, this.format, this.capacity, { usage: BUFFER_DYNAMIC, data: this.data });

    const m = new ShaderMaterial({
      uniqueName: 'nocity-lamp-decal',
      attributes: {
        vertex_position: SEMANTIC_POSITION,
        instance_place: SEMANTIC_ATTR8,
        instance_light: SEMANTIC_ATTR9,
      },
      vertexGLSL: VERTEX_GLSL,
      fragmentGLSL: FRAGMENT_GLSL,
      vertexWGSL: VERTEX_WGSL,
      fragmentWGSL: FRAGMENT_WGSL,
    });
    m.name = name;
    if (streak) m.setDefine('STREAK', true);
    m.blendType = BLEND_ADDITIVE;
    m.depthWrite = false;
    m.cull = CULLFACE_NONE;
    m.setParameter('uGlowMap', glow);
    m.setParameter('uDecal', this.params);
    m.update();
    this.material = m;

    this.meshInstance = new MeshInstance(mesh, m);
    this.meshInstance.setInstancing(this.buffer);
    this.meshInstance.instancingCount = 0;
    this.entity = new Entity(name);
    this.entity.addComponent('render', {
      meshInstances: [this.meshInstance],
      castShadows: false,
      receiveShadows: false,
    });
    parent.addChild(this.entity);
  }

  begin(): void {
    this.count = 0;
    this.changed = false;
  }

  push(x: number, y: number, z: number, size: number, rgb: readonly [number, number, number], strength: number): void {
    if (this.count === this.capacity) this.grow();
    const o = this.count * DECAL_FLOATS;
    const d = this.data;
    if (
      d[o] !== x ||
      d[o + 1] !== y ||
      d[o + 2] !== z ||
      d[o + 3] !== size ||
      d[o + 4] !== rgb[0] ||
      d[o + 5] !== rgb[1] ||
      d[o + 6] !== rgb[2] ||
      d[o + 7] !== Math.fround(strength)
    ) {
      writeDecal(d, this.count, x, y, z, size, rgb, strength);
      this.changed = true;
    }
    this.count++;
  }

  end(brightness: number, fogDensity: number, fogFalloff: number): void {
    if (this.changed) this.buffer.unlock(0, this.count * DECAL_FLOATS * 4);
    if (this.meshInstance.instancingCount !== this.count) this.meshInstance.instancingCount = this.count;
    const p = this.params;
    if (p[0] !== Math.fround(brightness) || p[1] !== Math.fround(fogDensity) || p[2] !== Math.fround(fogFalloff)) {
      p[0] = brightness;
      p[1] = fogDensity;
      p[2] = fogFalloff;
      this.material.setParameter('uDecal', p);
    }
  }

  /** A larger buffer of the same format: no new shader, one new GPU buffer. */
  private grow(): void {
    this.capacity *= 2;
    const data = new Float32Array(this.capacity * DECAL_FLOATS);
    data.set(this.data);
    const buffer = new VertexBuffer(this.device, this.format, this.capacity, { usage: BUFFER_DYNAMIC, data });
    this.meshInstance.setInstancing(buffer);
    this.buffer.destroy();
    this.buffer = buffer;
    this.data = data;
    this.changed = true;
  }

  destroy(): void {
    this.entity.destroy();
    this.buffer.destroy();
    this.material.destroy();
  }
}

function quadMesh(device: GraphicsDevice): Mesh {
  const mesh = new Mesh(device);
  mesh.setPositions([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5]);
  mesh.setIndices([0, 2, 1, 0, 3, 2]);
  mesh.update(PRIMITIVE_TRIANGLES);
  return mesh;
}

export class Lamps {
  /** Development switch (`?off=lights`): pooled lights stay at intensity 0. */
  realLightsEnabled = true;
  /** Development switch (`?off=decals`): no decal instances are drawn. */
  decalsEnabled = true;
  private readonly state: LampState;
  private readonly registered = new Map<number, Registered>();
  private readonly lights: Record<LightType, PooledLight[]>;
  private readonly root: Entity;
  private readonly mesh: Mesh;
  private readonly glow: DecalLayer;
  private readonly streak: DecalLayer;
  private readonly fogFalloff: number;
  private readonly color = new Color();

  constructor(app: AppBase, options: LampsOptions) {
    const maxBudget = Math.max(0, Math.floor(options.maxBudget ?? POOL_HIGH.budget));
    this.state = new LampState(maxBudget, options.budget ?? maxBudget, {
      fadeSeconds: POOL_HIGH.fadeSeconds,
      hold: POOL_HIGH.hold,
    });
    this.fogFalloff = options.fogHeightFalloff ?? FOG_HEIGHT_FALLOFF;
    this.root = new Entity('lamps');
    (options.parent ?? app.root).addChild(this.root);

    const make = (type: LightType, i: number): PooledLight => {
      const entity = new Entity(`pool-${type}-${i}`);
      entity.addComponent('light', {
        type,
        color: new Color(1, 1, 1),
        intensity: 0,
        range: 1,
        castShadows: false,
        ...(type === 'spot' ? { innerConeAngle: 20, outerConeAngle: 60 } : {}),
      });
      const light = entity.light;
      if (!light) throw new Error('Light component missing');
      light.falloffMode = LIGHTFALLOFF_INVERSESQUARED;
      this.root.addChild(entity);
      return { entity, light, lamp: null, intensity: 0 };
    };
    this.lights = {
      omni: this.state.slots.omni.map((_, i) => make('omni', i)),
      spot: this.state.slots.spot.map((_, i) => make('spot', i)),
    };

    const device = app.graphicsDevice;
    this.mesh = quadMesh(device);
    this.mesh.incRefCount();
    this.glow = new DecalLayer(device, 'lamp-glow', this.mesh, options.glowTexture, false, this.root);
    this.streak = new DecalLayer(device, 'lamp-streak', this.mesh, options.glowTexture, true, this.root);
  }

  /** Current Real_Light_Budget. */
  get budget(): number {
    return this.state.budget;
  }

  /** Number of registered Lamps, including removed ones still fading out. */
  get size(): number {
    return this.state.size;
  }

  /**
   * Changes the Real_Light_Budget (for a Quality_Tier switch), clamped to the
   * entity count. Lights of the old budget fade out before the new ones fade
   * in; no entity is created or destroyed.
   */
  setBudget(budget: number): void {
    this.state.setBudget(budget);
  }

  /** Registers a Lamp and returns its id. */
  add(spec: LampSpec): number {
    const p = spec.position;
    const id = this.state.add({ x: p.x, y: p.y, z: p.z, kind: spec.kind, type: spec.spot ? 'spot' : 'omni' });
    this.registered.set(id, { spec, linear: rgbToLinear(spec.color), anchors: decalAnchors(spec) });
    return id;
  }

  /** Fades the Lamp and its decals out; its Real_Light returns to the pool. */
  remove(id: number): void {
    this.state.remove(id);
  }

  /** Number of pooled Real_Lights with intensity above zero this frame. */
  activeRealLights(): number {
    let n = 0;
    for (const type of LIGHT_TYPES) for (const l of this.lights[type]) if (l.intensity > 0) n++;
    return n;
  }

  /** Lit pooled Real_Lights per Lamp kind this frame (Benchmark_Tool diagnostics). */
  activeRealLightsByKind(): Partial<Record<LampKind, number>> {
    const out: Partial<Record<LampKind, number>> = {};
    for (const type of LIGHT_TYPES) {
      for (const l of this.lights[type]) {
        const kind = l.lamp === null ? undefined : this.registered.get(l.lamp)?.spec.kind;
        if (l.intensity > 0 && kind) out[kind] = (out[kind] ?? 0) + 1;
      }
    }
    return out;
  }

  /** Advances the pool by `dt` seconds and applies it to the lights and decals. `focus` is the camera target. */
  update(dt: number, env: EnvParams, focus: Vec3Like): void {
    const pos: Focus = { x: focus.x, y: focus.y, z: focus.z };
    this.state.update(dt, env.lamps, pos);
    this.applyLights();
    this.applyDecals(env);
    for (const id of [...this.registered.keys()]) if (!this.state.entry(id)) this.registered.delete(id);
  }

  private applyLights(): void {
    for (const type of LIGHT_TYPES) {
      const slots = this.state.slots[type];
      const lights = this.lights[type];
      for (let i = 0; i < lights.length; i++) {
        const pooled = lights[i]!;
        const id = slots[i] ?? null;
        const entry = id === null ? undefined : this.state.entry(id);
        const reg = id === null ? undefined : this.registered.get(id);
        let intensity = 0;
        if (id !== null && entry && reg) {
          if (pooled.lamp !== id) this.setUp(pooled, reg.spec);
          pooled.lamp = id;
          if (this.realLightsEnabled) intensity = reg.spec.intensity * entry.strength * this.state.weight(id);
        } else {
          pooled.lamp = null;
        }
        if (pooled.intensity !== intensity) {
          pooled.light.intensity = intensity;
          pooled.intensity = intensity;
        }
      }
    }
  }

  /** Moves a pooled light to its new Lamp and gives it the Lamp's color, range, and cone. */
  private setUp(pooled: PooledLight, spec: LampSpec): void {
    const { light, entity } = pooled;
    entity.setPosition(spec.position.x, spec.position.y, spec.position.z);
    light.color = this.color.set(spec.color[0], spec.color[1], spec.color[2]);
    light.range = spec.range;
    light.volumetricScattering = spec.scattering ?? 1;
    if (spec.spot) {
      light.innerConeAngle = spec.spot.innerAngle;
      light.outerConeAngle = spec.spot.outerAngle;
      entity.setEulerAngles(spec.spot.pitch, 0, 0);
    }
  }

  private applyDecals(env: EnvParams): void {
    this.glow.begin();
    this.streak.begin();
    if (this.decalsEnabled) {
      for (const entry of this.state.lamps()) {
        const reg = this.registered.get(entry.id);
        const a = reg?.anchors;
        if (!reg || !a || (a.glow.length === 0 && a.streak === null)) continue;
        const { glow, streak } = lampDecalStrengths(entry, this.state.weight(entry.id), env.wetness);
        const g = glow * a.glowScale * GLOW_GAIN;
        const s = streak * STREAK_GAIN;
        if (g > 1e-4) for (const p of a.glow) this.glow.push(p[0], p[1] + GLOW_LIFT, p[2], a.glowSize, reg.linear, g);
        if (a.streak && s > 1e-4) {
          this.streak.push(a.streak[0], a.streak[1] + STREAK_LIFT, a.streak[2], a.streakSize, reg.linear, s);
        }
      }
    }
    this.glow.end(glowIntensity(env.wetness), env.fogDensity, this.fogFalloff);
    this.streak.end(STREAK_INTENSITY, env.fogDensity, this.fogFalloff);
  }

  /** Destroys the light entities, decal meshes, and materials. Only for tearing the stage down. */
  destroy(): void {
    this.glow.destroy();
    this.streak.destroy();
    this.mesh.decRefCount();
    if (this.mesh.refCount < 1) this.mesh.destroy();
    this.root.destroy();
  }
}
