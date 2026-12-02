/**
 * Rain as falling streaks around the point the camera looks at. One static
 * mesh of thin boxes, drawn twice and scrolled down, so it costs two draw
 * calls and no per-frame vertex updates.
 */
import { BLEND_ADDITIVE, Color, Entity, StandardMaterial } from 'playcanvas';
import { box } from '../core/kit';
import type { Box } from '../core/kit';
import { mulberry32 } from '../core/prng';
import { boxesToEntity } from './boxMesh';
import type { Stage } from './stage';

const AREA = 40;
const HEIGHT = 24;
const FALL_SPEED = 22;

export class Rain {
  private readonly root = new Entity('rain');
  private readonly layers: Entity[] = [];
  private readonly material = new StandardMaterial();
  private offset = 0;

  constructor(
    private readonly stage: Stage,
    count: number,
  ) {
    const m = this.material;
    m.useLighting = false;
    m.diffuse = new Color(0, 0, 0);
    m.emissive = new Color(0.7, 0.76, 0.86);
    m.emissiveIntensity = 0;
    m.blendType = BLEND_ADDITIVE;
    m.depthWrite = false;
    m.useFog = false;
    m.update();
    const rng = mulberry32(404);
    const boxes: Box[] = [];
    for (let i = 0; i < count; i++) {
      const x = (rng() - 0.5) * AREA;
      const z = (rng() - 0.5) * AREA;
      const y = rng() * HEIGHT;
      const len = 0.5 + rng() * 0.5;
      boxes.push(box(x, y, z, 0.018, len, 0.018, 'stone'));
    }
    for (let i = 0; i < 2; i++) {
      const layer = boxesToEntity(stage.device, boxes, () => m, `rain-${i}`);
      layer.render!.castShadows = false;
      this.layers.push(layer);
      this.root.addChild(layer);
    }
    stage.app.root.addChild(this.root);
  }

  update(dt: number, centerX: number, centerZ: number, viewDistance: number): void {
    const rain = this.stage.env.current.rain;
    this.root.enabled = rain > 0.01;
    if (!this.root.enabled) return;
    // Larger and thicker when far away, so streaks stay visible on screen.
    const scale = Math.max(1, viewDistance / 40);
    this.root.setLocalScale(scale, scale, scale);
    this.root.setPosition(centerX, 0, centerZ);
    this.offset = (this.offset + (dt * FALL_SPEED) / scale) % HEIGHT;
    this.layers[0]!.setLocalPosition(0, -this.offset, 0);
    this.layers[1]!.setLocalPosition(0, HEIGHT - this.offset, 0);
    this.material.emissiveIntensity = 0.3 * rain;
    this.material.update();
  }
}
