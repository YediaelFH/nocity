/**
 * The shared stage for the city and the `?gallery` page: graphics device,
 * application, camera with `CameraFrame` effects, sun, environment
 * (time of day and weather), and the High/Low quality tiers.
 */
import {
  AppBase,
  AppOptions,
  BatchManager,
  CameraComponentSystem,
  CameraFrame,
  Color,
  DEVICETYPE_WEBGL2,
  DEVICETYPE_WEBGPU,
  Entity,
  FILLMODE_FILL_WINDOW,
  FOG_LINEAR,
  FOG_NONE,
  LightComponentSystem,
  Quat,
  RESOLUTION_AUTO,
  RenderComponentSystem,
  SHADOWUPDATE_NONE,
  SHADOWUPDATE_THISFRAME,
  SHADOW_PCF3_32F,
  SSAOTYPE_LIGHTING,
  SSAOTYPE_NONE,
  TONEMAP_ACES2,
  Vec3,
  createGraphicsDevice,
} from 'playcanvas';
import type { BoundingBox, GraphicsDevice, MeshInstance } from 'playcanvas';
import { DistrictBatching } from './batching';
import { CityMaterials } from './cityMaterials';
import { parseDevSwitches } from './devSwitches';
import type { DevSwitches } from './devSwitches';
import { EnvironmentBlender } from './environment';
import type { EnvParams, Rgb, TimeOfDay, Weather } from './environment';
import { Lamps } from './lamps';
import type { Vec3Like } from './lamps';
import { TIERS } from './tiers';
import type { Quality } from './tiers';

export type { Quality } from './tiers';

/** Upper bound for the device pixel ratio (`tech.md`). */
const MAX_PIXEL_RATIO = 2;
/**
 * High tier render scale. TAA upscaling accumulates the jittered frames at full
 * resolution, so 0.75 looked the same as 1 in the spike at about 10 fps more.
 */
const HIGH_RENDER_SCALE = 0.75;
/** Pooled light entities: the largest Real_Light_Budget of any tier, created once. */
const MAX_REAL_LIGHTS = Math.max(...Object.values(TIERS).map((t) => t.realLightBudget));

export interface StageOptions {
  time: TimeOfDay;
  weather: Weather;
  quality: Quality;
  /**
   * Development only: profiling switches from `devSwitches.ts`. Defaults to the
   * current URL in development builds and to the empty set in production.
   */
  switches?: DevSwitches;
}

const color = (c: Rgb) => new Color(c[0], c[1], c[2]);

export class Stage {
  readonly app: AppBase;
  readonly device: GraphicsDevice;
  readonly camera: Entity;
  readonly frame: CameraFrame;
  readonly sun: Entity;
  readonly env: EnvironmentBlender;
  readonly materials: CityMaterials;
  /** Every Lamp of the scene and the fixed Real_Light pool that lights the nearest ones. */
  readonly lamps: Lamps;
  /**
   * Static batch groups per district and detail level. The stage shows the
   * detail level for the camera distance and tier every frame.
   */
  readonly batching: DistrictBatching;
  /** Development-only profiling switches; empty in production builds. */
  readonly switches: DevSwitches;
  quality: Quality;
  /** Frames per second, averaged over half a second. */
  fps = 0;
  /** Seconds since the stage started. */
  time = 0;
  /** Distance from the camera to what it looks at; set by the camera rig, used for fog and shadows. */
  viewDistance = 80;
  /** What the camera looks at; the light pool ranks Lamps by their distance to it. */
  private readonly focus = new Vec3();
  private readonly listeners: ((dt: number) => void)[] = [];
  private envDirty = true;
  /** Set when new materials were created and need the current environment once. */
  materialsDirty = true;
  /** Set by `markSceneChanged`; re-renders the sun shadow map on the next frame. */
  private sceneDirty = false;
  private frameCount = 0;
  private frameTime = 0;
  /** Camera pose when the sun shadow map was last rendered; NaN forces the first render. */
  private readonly shadowPose = new Float64Array(7).fill(Number.NaN);
  private shadowFov = Number.NaN;
  /** True when the shadow map is fitted to fixed caster bounds (`setShadowCasterBounds`). */
  private shadowsFixed = false;

  private constructor(app: AppBase, options: StageOptions, switches: DevSwitches) {
    this.app = app;
    this.device = app.graphicsDevice;
    this.switches = switches;
    this.off = switches.off;
    this.quality = options.quality;
    this.env = new EnvironmentBlender(options.time, options.weather);
    this.materials = new CityMaterials(this.device);
    this.lamps = new Lamps(app, {
      glowTexture: this.materials.textures.glow,
      budget: TIERS[this.quality].realLightBudget,
      maxBudget: MAX_REAL_LIGHTS,
    });
    this.lamps.realLightsEnabled = !switches.off.has('lights');
    this.lamps.decalsEnabled = !switches.off.has('decals');
    // `?off=batching` keeps every mesh separate; the detail switch then toggles entities.
    this.batching = new DistrictBatching(app, { enabled: !switches.off.has('batching') });

    this.camera = new Entity('camera');
    this.camera.addComponent('camera', {
      clearColor: new Color(0.1, 0.1, 0.15),
      fov: 18,
      nearClip: 0.5,
      farClip: 900,
      toneMapping: TONEMAP_ACES2,
    });
    app.root.addChild(this.camera);

    this.sun = new Entity('sun');
    this.sun.addComponent('light', {
      type: 'directional',
      color: new Color(1, 0.9, 0.8),
      intensity: 1,
      castShadows: true,
      shadowResolution: 2048,
      shadowDistance: 160,
      shadowBias: 0.25,
      normalOffsetBias: 0.06,
      shadowType: SHADOW_PCF3_32F,
      numCascades: 1,
      // The city is static, so the shadow map renders only when the camera,
      // the sun, or the scene changes (see `updateShadows`).
      shadowUpdateMode: SHADOWUPDATE_NONE,
    });
    app.root.addChild(this.sun);

    const cameraComponent = this.camera.camera;
    if (!cameraComponent) throw new Error('Camera component missing');
    this.frame = new CameraFrame(app, cameraComponent);
    this.frame.rendering.toneMapping = TONEMAP_ACES2;
    this.frame.grading.enabled = true;
    this.frame.vignette.inner = 0.55;
    this.frame.vignette.outer = 1.35;
    this.frame.vignette.curvature = 0.6;
    this.frame.bloom.blurLevel = 7;
    const fog = this.frame.volumetricFog;
    fog.heightBase = 0;
    fog.heightFalloff = 0.12;
    fog.anisotropy = 0.55;
    fog.extinction = 0.6;
    fog.localIntensity = 1.2;
    // TAA smooths the raymarch noise, so few steps are enough (spike measurements).
    fog.localSteps = 6;
    fog.steps = 12;
    fog.maxDistance = 400;
    this.applyQuality();

    app.on('update', (dt: number) => this.tick(dt));
  }

  static async create(canvas: HTMLCanvasElement, options: StageOptions): Promise<Stage> {
    const switches = options.switches ?? parseDevSwitches(window.location.search, import.meta.env.DEV);
    // WebGPU first, WebGL 2 as fallback (Requirement 7.1); `?device=` forces one in development.
    const deviceTypes =
      switches.device === 'webgl2'
        ? [DEVICETYPE_WEBGL2]
        : switches.device === 'webgpu'
          ? [DEVICETYPE_WEBGPU]
          : [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2];
    const device = await createGraphicsDevice(canvas, {
      deviceTypes,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    const appOptions = new AppOptions();
    appOptions.graphicsDevice = device;
    appOptions.componentSystems = [RenderComponentSystem, CameraComponentSystem, LightComponentSystem];
    // Static batching per district (design D4, `batching.ts`).
    appOptions.batchManager = BatchManager;
    const app = new AppBase(canvas);
    app.init(appOptions);
    app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
    app.setCanvasResolution(RESOLUTION_AUTO);
    const onResize = () => app.resizeCanvas();
    window.addEventListener('resize', onResize);
    app.on('destroy', () => window.removeEventListener('resize', onResize));
    app.scene.lighting.maxLightsPerCell = 16;
    app.scene.lighting.shadowsEnabled = false;
    app.scene.lighting.cookiesEnabled = false;
    if (switches.gpuTimings) {
      // Only the profiler build of PlayCanvas has a GPU profiler; release builds lack it.
      const profiler: { enabled: boolean } | undefined = device.gpuProfiler;
      if (profiler) profiler.enabled = true;
    }
    const stage = new Stage(app, options, switches);
    app.start();
    return stage;
  }

  get deviceType(): string {
    return this.device.deviceType;
  }

  onUpdate(listener: (dt: number) => void): void {
    this.listeners.push(listener);
  }

  setEnvironment(time: TimeOfDay, weather: Weather, instant = false): void {
    this.env.set(time, weather, instant);
    this.envDirty = true;
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.applyQuality();
    this.lamps.setBudget(TIERS[quality].realLightBudget);
    // Shows the other detail group if the tier changes it; creates no mesh.
    this.batching.update(this.viewDistance, TIERS[quality]);
    this.envDirty = true;
  }

  /**
   * Call after adding, changing, or moving buildings or props in a district:
   * its batch groups are rebuilt on the next frame (static batches bake world
   * positions) and the sun shadow map renders once more.
   */
  markSceneChanged(district: string): void {
    this.batching.markDistrictDirty(district);
    this.sceneDirty = true;
  }

  /**
   * Mesh instances the renderer can draw: every visible mesh instance in the
   * scene's layers, each counted once. A batch counts as one; the source meshes
   * it replaced are out of the layers and do not count. Hidden batches of the
   * detail level not shown do not count either.
   */
  meshInstanceCount(): number {
    const seen = new Set<MeshInstance>();
    for (const layer of this.app.scene.layers.layerList) {
      for (const instance of layer.meshInstances) if (instance.visible) seen.add(instance);
    }
    return seen.size;
  }

  /**
   * Where the camera looks and how far away it is. The light pool ranks Lamps
   * by their distance to `target`; fog and shadows follow `distance`. Call it
   * from the camera rig update, every frame.
   */
  setFocus(target: Vec3Like, distance: number): void {
    this.focus.set(target.x, target.y, target.z);
    this.viewDistance = distance;
  }

  /**
   * Effects switched off for profiling with `?off=fog,fogLights,ssao,taa,shadows,bloom,lights,decals`
   * (parsed by `devSwitches.ts`). Development only; never set by the product UI.
   */
  private readonly off: DevSwitches['off'];

  private applyQuality(): void {
    const high = this.quality === 'high';
    this.device.maxPixelRatio = Math.min(window.devicePixelRatio || 1, high ? MAX_PIXEL_RATIO : 1);
    this.app.resizeCanvas();
    const f = this.frame;
    f.rendering.samples = 1;
    const taa = high && !this.off.has('taa');
    f.taa.enabled = taa;
    // Upscaling needs TAA; without it, a lower scale only blurs the pixel textures.
    f.taa.upscale = taa;
    f.rendering.renderTargetScale = taa ? HIGH_RENDER_SCALE : 1;
    f.rendering.sharpness = taa ? 0.5 : 0;
    f.ssao.type = high && !this.off.has('ssao') ? SSAOTYPE_LIGHTING : SSAOTYPE_NONE;
    f.ssao.intensity = 0.45;
    f.ssao.radius = 12;
    f.ssao.scale = 0.5;
    f.volumetricFog.enabled = high && !this.off.has('fog');
    f.volumetricFog.localOmniLights = high && !this.off.has('fogLights');
    f.volumetricFog.localSpotLights = high && !this.off.has('fogLights');
    f.volumetricFog.scale = 0.5;
    f.bloom.highQuality = false;
    if (this.sun.light) this.sun.light.castShadows = high;
    f.update();
  }

  private applyEnvironment(env: EnvParams): void {
    const high = this.quality === 'high';
    const scene = this.app.scene;
    scene.ambientLight = color(env.ambientColor);

    // Sun direction: the light shines along its local -Y, so rotate +Y onto the direction toward the sun.
    const el = (env.sunElevation * Math.PI) / 180;
    const az = (env.sunAzimuth * Math.PI) / 180;
    const toSun = new Vec3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    const up = Vec3.UP;
    const axis = new Vec3().cross(up, toSun);
    const rotation = new Quat();
    if (axis.length() > 1e-5) {
      axis.normalize();
      rotation.setFromAxisAngle(axis, (Math.acos(Math.min(1, Math.max(-1, up.dot(toSun)))) * 180) / Math.PI);
    }
    this.sun.setRotation(rotation);
    const sunLight = this.sun.light;
    if (sunLight) {
      sunLight.color = color(env.sunColor);
      sunLight.intensity = env.sunIntensity;
      if (!this.shadowsFixed) sunLight.shadowDistance = this.viewDistance + 70;
      sunLight.castShadows = high && env.sunIntensity > 0.4 && !this.off.has('shadows');
    }

    const cameraComponent = this.camera.camera;
    if (cameraComponent) cameraComponent.clearColor = color(env.skyColor);

    // Low tier: cheap distance fog that starts behind what the camera looks at.
    if (high) {
      scene.fog.type = FOG_NONE;
    } else {
      scene.fog.type = FOG_LINEAR;
      scene.fog.color = color(env.skyColor);
      scene.fog.start = this.viewDistance * 0.9;
      scene.fog.end = this.viewDistance * 0.9 + 1.1 / Math.max(env.fogDensity, 0.002);
    }

    const f = this.frame;
    const fog = f.volumetricFog;
    fog.density = env.fogDensity;
    fog.tint = color(env.fogColor);
    fog.ambientColor = color(env.fogColor);
    fog.ambientIntensity = env.fogAmbient;
    fog.light = env.sunIntensity > 0.3 ? (sunLight ?? null) : null;
    fog.intensity = 1;
    f.bloom.intensity = this.off.has('bloom') ? 0 : env.bloom;
    f.grading.brightness = env.brightness;
    f.grading.contrast = env.contrast;
    f.grading.saturation = env.saturation;
    f.grading.tint = color(env.tint);
    f.vignette.intensity = env.vignette;
    f.update();
  }

  private tick(dt: number): void {
    this.time += dt;
    this.frameCount++;
    this.frameTime += dt;
    if (this.frameTime >= 0.5) {
      this.fps = this.frameCount / this.frameTime;
      this.frameCount = 0;
      this.frameTime = 0;
    }
    if (this.env.update(dt)) this.envDirty = true;
    const changed = this.envDirty || this.materialsDirty || this.sceneDirty;
    this.sceneDirty = false;
    if (this.envDirty) {
      this.applyEnvironment(this.env.current);
      this.envDirty = this.env.blending;
    }
    this.materials.apply(this.env.current, this.time, changed);
    this.materialsDirty = false;
    for (const listener of this.listeners) listener(dt);
    // After the listeners, so the detail level follows this frame's camera distance.
    this.batching.update(this.viewDistance, TIERS[this.quality]);
    // After the listeners, so the pool ranks Lamps against this frame's focus.
    this.lamps.update(dt, this.env.current, this.focus);
    this.updateShadows(changed);
  }

  /**
   * Renders the sun shadow map only on frames where the camera moved or the
   * environment or scene changed. The directional shadow map is fitted to the
   * camera view, so a still camera can reuse it. Saves the shadow pass, the
   * most expensive High tier effect, whenever the view is idle.
   */
  private updateShadows(sceneChanged: boolean): void {
    const light = this.sun.light;
    if (!light) return;
    if (this.shadowsFixed) {
      if (sceneChanged) light.shadowUpdateMode = SHADOWUPDATE_THISFRAME;
      return;
    }
    const p = this.camera.getPosition();
    const r = this.camera.getRotation();
    const pose = [p.x, p.y, p.z, r.x, r.y, r.z, r.w];
    const fov = this.camera.camera?.fov ?? 0;
    let moved = Math.abs(fov - this.shadowFov) > 1e-4;
    for (let i = 0; i < pose.length; i++) {
      if (!(Math.abs((pose[i] ?? 0) - (this.shadowPose[i] ?? Number.NaN)) < 1e-4)) moved = true;
    }
    if (moved || sceneChanged) {
      this.shadowPose.set(pose);
      this.shadowFov = fov;
      light.shadowUpdateMode = SHADOWUPDATE_THISFRAME;
    }
  }

  /**
   * Fits the sun shadow map to a fixed world box around the static shadow
   * casters instead of the camera view. The map then renders only when the sun
   * or the scene changes, never because the camera moved, and its texel density
   * stays constant at every zoom level. Pass `null` to fit it to the camera.
   */
  setShadowCasterBounds(bounds: BoundingBox | null): void {
    const light = this.sun.light;
    if (!light) return;
    light.shadowBounds = bounds;
    this.shadowsFixed = bounds !== null;
    this.envDirty = true;
  }

  /** Call when the view distance changed a lot, so fog and shadows follow. */
  markViewChanged(): void {
    this.envDirty = true;
  }
}
