/**
 * C2 lighting: tunes the shared material family in place (so the architecture and
 * environment clones inherit the same emissive balance) and adds the warm/cool
 * point-light rig under the slice root.
 *
 * Runs first, before the other builders clone `ctx.materials`.
 */
import { Color, Entity, Vec3 } from 'playcanvas';
import type { C2Context } from './contract';
import { LAYOUT } from './contract';

interface GradingOffset {
  readonly contrast: number;
  readonly saturation: number;
}

/**
 * Offsets applied on top of the stage environment grading. The warm state
 * starts from a low-contrast, high-brightness dusk preset and reads pale, so
 * it gets the stronger contrast pull; the cool shadow separation comes from
 * lighting the frontage with a warm fill instead of lowering saturation.
 */
const WARM_GRADING: GradingOffset = { contrast: 0.06, saturation: -0.01 };
const NEUTRAL_GRADING: GradingOffset = { contrast: 0.05, saturation: -0.02 };

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

function pointLight(
  root: Entity,
  name: string,
  position: Vec3,
  color: Color,
  intensity: number,
  range: number,
): void {
  const entity = new Entity(name);
  entity.addComponent('light', {
    type: 'point',
    color,
    intensity,
    range,
    castShadows: false,
  });
  entity.setPosition(position);
  root.addChild(entity);
}

/**
 * Nudges the frame grading on top of whatever the stage environment applies.
 * `Stage` re-applies `env.contrast`/`env.saturation` whenever the environment
 * changes (and again while it blends), so the offset has to be re-asserted and
 * the frame updated only when the values actually drift.
 */
function tuneGrading(ctx: C2Context, offset: GradingOffset): void {
  const frame = ctx.stage.frame;
  const apply = (): void => {
    const env = ctx.stage.env.current;
    const contrast = clamp(env.contrast + offset.contrast, 0.5, 1.5);
    const saturation = clamp(env.saturation + offset.saturation, 0, 2);
    const grading = frame.grading;
    if (Math.abs(grading.contrast - contrast) > 1e-4 || Math.abs(grading.saturation - saturation) > 1e-4) {
      grading.contrast = contrast;
      grading.saturation = saturation;
      frame.update();
    }
  };
  apply();
  ctx.stage.onUpdate(apply);
}

export function build(ctx: C2Context): void {
  const warm = ctx.light === 'warm';
  const materials = ctx.materials;

  materials.interior.emissiveIntensity = warm ? 0.95 : 0.72;
  materials.interior.update();
  materials.windowGlow.emissiveIntensity = warm ? 0.7 : 0.42;
  materials.windowGlow.update();
  // The sign face stays a deep burgundy; only the lettering is emissive. A warm
  // cream emissive (not white) plus a low-gloss face keeps the text legible
  // against the facade in both states without blooming into a white bar. The
  // text orientation itself is architecture's UV responsibility.
  materials.sign.emissive = new Color(1, 0.85, 0.62);
  materials.sign.emissiveIntensity = warm ? 0.8 : 0.5;
  materials.sign.gloss = 0.28;
  materials.sign.update();
  materials.bulb.emissiveIntensity = warm ? 3.4 : 1.2;
  materials.bulb.update();

  // Low-opacity glass keeps the interior read through it; the warm emissive only
  // tints it, it must not turn the storefront into a white pane.
  materials.glass.opacity = warm ? 0.2 : 0.22;
  materials.glass.emissiveIntensity = warm ? 0.07 : 0.05;
  materials.glass.update();

  // Pull the exposure down so the plaster and the burgundy sign keep their
  // colour instead of clipping; the dusk preset already renders at brightness
  // 1.15 and midday paving clipped near white.
  ctx.stage.app.scene.exposure = warm ? 0.86 : 0.92;

  // Darken the paving albedo once (texture and tiling untouched) so the sunlit
  // plaza stops blowing out while the warm lamp pools still read on it.
  materials.paving.diffuse = new Color(0.6, 0.58, 0.55);
  materials.paving.update();

  tuneGrading(ctx, warm ? WARM_GRADING : NEUTRAL_GRADING);

  // Six dynamic point lights: warm café fill, two warm street-lamp pools, a cool
  // sky fill, a cool left rim and a soft awning uplight. The warm state keeps a
  // strong warm-to-cool ratio on the frontage (plaster stays warm-neutral) and
  // the lamp pools read as amber discs on the paving.
  pointLight(
    ctx.root,
    'c2-cafe-fill',
    new Vec3(0, 2.4, 1.2),
    new Color(1, 0.76, 0.5),
    warm ? 2.4 : 0.85,
    9,
  );
  let lampIndex = 0;
  for (const [x, z] of LAYOUT.lamps) {
    pointLight(
      ctx.root,
      `c2-lamp-${lampIndex++}`,
      new Vec3(x, 3.1, z),
      new Color(1, 0.66, 0.38),
      warm ? 3.5 : 0.8,
      7.5,
    );
  }
  pointLight(
    ctx.root,
    'c2-sky-fill',
    new Vec3(10, 8, 14),
    new Color(0.52, 0.66, 0.9),
    warm ? 1.2 : 1.4,
    30,
  );
  pointLight(
    ctx.root,
    'c2-cool-rim',
    new Vec3(-9, 5, 7),
    new Color(0.46, 0.58, 0.82),
    warm ? 0.7 : 0.65,
    22,
  );
  pointLight(
    ctx.root,
    'c2-awning-uplight',
    new Vec3(0, 2.5, 1.4),
    new Color(1, 0.72, 0.46),
    warm ? 1.0 : 0.35,
    6,
  );
}
