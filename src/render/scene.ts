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
  createGraphicsDevice,
} from 'playcanvas';

/** Upper bound for the device pixel ratio, to keep phones and 4K screens fast. */
const MAX_PIXEL_RATIO = 2;

/** Narrow field of view, in degrees, for a near-isometric look from far away. */
const CAMERA_FOV = 18;
const CAMERA_DISTANCE = 70;
const CAMERA_PITCH = 35;
const CAMERA_YAW = 45;

export interface CityScene {
  app: AppBase;
  /** Graphics backend that was actually created, for example "webgpu" or "webgl2". */
  deviceType: string;
}

/**
 * Creates the PlayCanvas application on `canvas` and builds the placeholder scene:
 * a dark ground plane, one box, and a narrow-FOV perspective camera.
 */
export async function createCityScene(canvas: HTMLCanvasElement): Promise<CityScene> {
  const device = await createGraphicsDevice(canvas, {
    deviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2],
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  device.maxPixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);

  const options = new AppOptions();
  options.graphicsDevice = device;
  options.componentSystems = [RenderComponentSystem, CameraComponentSystem, LightComponentSystem];

  const app = new AppBase(canvas);
  app.init(options);
  app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
  app.setCanvasResolution(RESOLUTION_AUTO);

  const onResize = () => app.resizeCanvas();
  window.addEventListener('resize', onResize);
  app.on('destroy', () => window.removeEventListener('resize', onResize));

  app.scene.ambientLight = new Color(0.03, 0.04, 0.07);

  addCamera(app);
  addLights(app);
  addGround(app);
  addBox(app);

  app.start();
  return { app, deviceType: device.deviceType };
}

function addCamera(app: AppBase): void {
  const camera = new Entity('camera');
  camera.addComponent('camera', {
    clearColor: new Color(0.02, 0.027, 0.05),
    fov: CAMERA_FOV,
    nearClip: 1,
    farClip: 400,
    toneMapping: TONEMAP_ACES2,
  });
  // Orbit position: yaw around Y, then pitch down toward the origin.
  camera.setEulerAngles(-CAMERA_PITCH, CAMERA_YAW, 0);
  const forward = camera.forward.clone();
  camera.setPosition(forward.mulScalar(-CAMERA_DISTANCE));
  app.root.addChild(camera);
}

function addLights(app: AppBase): void {
  // Weak cool moonlight as a fill; the city's own lights will dominate later.
  const moon = new Entity('moon');
  moon.addComponent('light', {
    type: 'directional',
    color: new Color(0.45, 0.55, 0.8),
    intensity: 0.35,
  });
  moon.setEulerAngles(50, 30, 0);
  app.root.addChild(moon);

  // Magenta neon spill next to the box.
  const neon = new Entity('neon');
  neon.addComponent('light', {
    type: 'omni',
    color: new Color(1, 0.2, 0.75),
    intensity: 2,
    range: 10,
  });
  neon.setPosition(2.2, 1.5, 1.8);
  app.root.addChild(neon);
}

function addGround(app: AppBase): void {
  const material = new StandardMaterial();
  material.diffuse = new Color(0.04, 0.06, 0.08);
  material.gloss = 0.6;
  material.update();

  const ground = new Entity('ground');
  ground.addComponent('render', { type: 'plane', material });
  ground.setLocalScale(30, 1, 30);
  app.root.addChild(ground);
}

function addBox(app: AppBase): void {
  const material = new StandardMaterial();
  material.diffuse = new Color(0.12, 0.2, 0.24);
  material.emissive = new Color(0.0, 0.35, 0.45);
  material.emissiveIntensity = 0.4;
  material.update();

  const box = new Entity('box');
  box.addComponent('render', { type: 'box', material });
  box.setLocalScale(2, 3, 2);
  box.setPosition(0, 1.5, 0);
  app.root.addChild(box);
}
