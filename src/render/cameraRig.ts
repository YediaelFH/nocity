/**
 * Orbit camera for the city: orbit 360°, pan, zoom, touch gestures, and
 * fly-to. Far away the camera uses a narrow FOV for a near-isometric look;
 * close up it widens the FOV and allows a lower pitch, so a facade can be seen
 * from across the street without the camera ending up inside the opposite row.
 */
import { Vec3 } from 'playcanvas';
import type { Entity } from 'playcanvas';
import { poseIsClear, resolveCameraMotion } from './cameraClearance';
import type { CameraMotionOptions, CameraMotionResult, CameraStateLike, ProtectedVolume } from './cameraClearance';

export interface CameraState {
  target: Vec3;
  yaw: number;
  pitch: number;
  distance: number;
}

export interface CameraRigOptions {
  minDistance: number;
  maxDistance: number;
  initial: CameraState;
  /**
   * Returns the protected building volumes the camera must stay outside of.
   * Defaults to none, which preserves the unobstructed behaviour of existing
   * pages and tests.
   */
  protectedVolumes?: () => readonly ProtectedVolume[];
  /** Vertical FOV for a distance. Defaults to the narrow-far `fovFor`. */
  fovAtDistance?: (distance: number) => number;
  /** Pitch limits in degrees. Defaults to `minPitchFor(distance)`..60. */
  pitchRange?: { min: number; max: number };
  /** Ignores user orbit input (right drag, two-finger twist, Q/E/R/F). */
  lockRotation?: boolean;
  /** Keeps the orbit target inside this XZ rect. Defaults to unbounded. */
  targetBounds?: { x0: number; z0: number; x1: number; z1: number };
}

/** Clamps an orbit target into an XZ rect; pure, exported for tests. */
export function clampTarget(
  target: { x: number; z: number },
  bounds: { x0: number; z0: number; x1: number; z1: number } | undefined,
): void {
  if (bounds === undefined) return;
  target.x = Math.min(bounds.x1, Math.max(bounds.x0, target.x));
  target.z = Math.min(bounds.z1, Math.max(bounds.z0, target.z));
}

/** Narrow FOV far away (`visual-style.md`). */
const FAR_FOV = 18;
/** Wider FOV close up, so the camera fits between two rows of buildings. */
const NEAR_FOV = 40;
const FAR_MIN_PITCH = 20;
const NEAR_MIN_PITCH = 10;
const MAX_PITCH = 60;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Vertical FOV in degrees for a camera at `distance`. */
export function fovFor(distance: number): number {
  return NEAR_FOV + (FAR_FOV - NEAR_FOV) * smoothstep(8, 60, distance);
}

/** Lowest allowed pitch at `distance`: 20° far away, 10° close up. */
export function minPitchFor(distance: number): number {
  return NEAR_MIN_PITCH + (FAR_MIN_PITCH - NEAR_MIN_PITCH) * smoothstep(12, 45, distance);
}

interface PointerInfo {
  x: number;
  y: number;
  button: number;
  type: string;
}

export class CameraRig {
  readonly current: CameraState;
  readonly desired: CameraState;
  onTap: ((x: number, y: number) => void) | undefined;
  /** Called when the distance changes noticeably (fog and shadows follow it). */
  onViewChanged: (() => void) | undefined;
  private readonly pointers = new Map<number, PointerInfo>();
  private gesture: { span: number; angle: number; mx: number; my: number } | undefined;
  private tapStart: { id: number; x: number; y: number; t: number } | undefined;
  private flying = false;
  private lastReportedDistance = 0;
  private volumeProvider: () => readonly ProtectedVolume[];
  private readonly listeners = new AbortController();

  constructor(
    private readonly camera: Entity,
    private readonly canvas: HTMLCanvasElement,
    private readonly options: CameraRigOptions,
  ) {
    const clone = (s: CameraState): CameraState => ({ ...s, target: s.target.clone() });
    this.current = clone(options.initial);
    this.desired = clone(options.initial);
    this.volumeProvider = options.protectedVolumes ?? (() => []);
    this.bindInput();
    this.place();
  }

  /**
   * Replaces the protected volumes, either with a fixed list or a provider
   * consulted on every motion so scene changes apply immediately. Use before
   * publishing an occupied site and re-check `isExteriorPoseClear` afterwards.
   */
  setProtectedVolumes(volumes: readonly ProtectedVolume[] | (() => readonly ProtectedVolume[])): void {
    this.volumeProvider = typeof volumes === 'function' ? volumes : () => volumes;
  }

  /**
   * True when `state` (default: the current pose) keeps the near-plane envelope
   * outside every protected volume. Call this before publishing a scene change
   * that could enclose the camera.
   */
  isExteriorPoseClear(state: CameraState = this.current): boolean {
    return poseIsClear(state, this.volumeProvider(), this.clearanceOptions());
  }

  /** Removes every input listener; the rig no longer reacts to input. */
  dispose(): void {
    this.listeners.abort();
    this.pointers.clear();
  }

  /**
   * Sets the exact pose without clamping or clearance, for authored anchors.
   * The next user input applies the configured limits from this pose.
   */
  setPose(state: CameraState): void {
    this.assignState(this.current, state);
    this.assignState(this.desired, state);
    this.flying = false;
    this.place();
  }

  /** Moves smoothly to `state` (slower than direct input). */
  flyTo(state: Partial<CameraState>): void {
    if (state.target) this.desired.target.copy(state.target);
    if (state.yaw !== undefined) {
      // Take the short way around.
      const delta = ((((state.yaw - this.current.yaw) % 360) + 540) % 360) - 180;
      this.desired.yaw = this.current.yaw + delta;
    }
    if (state.distance !== undefined) this.desired.distance = state.distance;
    if (state.pitch !== undefined) this.desired.pitch = state.pitch;
    this.clampDesired();
    this.flying = true;
  }

  /** Jumps to `state` without animation. */
  jumpTo(state: Partial<CameraState>): void {
    this.flyTo(state);
    const resolved = this.resolve(this.current, this.desired);
    this.assignState(this.current, resolved.state);
    // Leave the wanted pose on the safe side, so further input moves away.
    if (!resolved.accepted) this.assignState(this.desired, this.current);
    this.flying = false;
    this.place();
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * (this.flying ? 2.6 : 12));
    const c = this.current;
    const d = this.desired;
    const next: CameraState = {
      target: new Vec3().lerp(c.target, d.target, k),
      yaw: c.yaw + (d.yaw - c.yaw) * k,
      pitch: c.pitch + (d.pitch - c.pitch) * k,
      // Zoom in log space, so it feels even at every distance.
      distance: Math.exp(Math.log(c.distance) + (Math.log(d.distance) - Math.log(c.distance)) * k),
    };
    const resolved = this.resolve(c, next);
    this.assignState(c, resolved.state);
    if (!resolved.accepted) {
      // Keep a usable exterior pose: stop at the last clear segment and park
      // the wanted pose there, so the next user input is relative to safety.
      this.assignState(d, c);
      this.flying = false;
    }
    if (this.flying && Math.abs(d.distance - c.distance) < 0.05 && c.target.distance(d.target) < 0.02) {
      this.flying = false;
    }
    this.place();
  }

  /** Runs a state change through the clearance policy. */
  private resolve(from: CameraStateLike, to: CameraStateLike): CameraMotionResult {
    const volumes = this.volumeProvider();
    if (volumes.length === 0) return { accepted: true, fraction: 1, state: to };
    return resolveCameraMotion(from, to, volumes, this.clearanceOptions());
  }

  private clearanceOptions(): CameraMotionOptions {
    return {
      nearClip: this.camera.camera?.nearClip ?? 0.5,
      aspect: this.canvas.clientHeight > 0 ? this.canvas.clientWidth / this.canvas.clientHeight : 1,
      fovAtDistance: this.options.fovAtDistance ?? fovFor,
    };
  }

  private assignState(destination: CameraState, source: CameraStateLike): void {
    destination.target.set(source.target.x, source.target.y, source.target.z);
    destination.yaw = source.yaw;
    destination.pitch = source.pitch;
    destination.distance = source.distance;
  }

  private place(): void {
    const c = this.current;
    const cameraComponent = this.camera.camera;
    if (cameraComponent) cameraComponent.fov = (this.options.fovAtDistance ?? fovFor)(c.distance);
    this.camera.setEulerAngles(-c.pitch, c.yaw, 0);
    const back = this.camera.forward.clone().mulScalar(-c.distance);
    this.camera.setPosition(c.target.x + back.x, c.target.y + back.y, c.target.z + back.z);
    if (Math.abs(Math.log(c.distance / (this.lastReportedDistance || 1))) > 0.08) {
      this.lastReportedDistance = c.distance;
      this.onViewChanged?.();
    }
  }

  private clampDesired(): void {
    const d = this.desired;
    d.distance = Math.min(this.options.maxDistance, Math.max(this.options.minDistance, d.distance));
    const range = this.options.pitchRange;
    d.pitch = range
      ? Math.min(range.max, Math.max(range.min, d.pitch))
      : Math.min(MAX_PITCH, Math.max(minPitchFor(d.distance), d.pitch));
    clampTarget(d.target, this.options.targetBounds);
  }

  /** World units per screen pixel at the target, for panning. */
  private unitsPerPixel(): number {
    const fov = ((this.options.fovAtDistance ?? fovFor)(this.current.distance) * Math.PI) / 180;
    return (2 * this.current.distance * Math.tan(fov / 2)) / Math.max(1, this.canvas.clientHeight);
  }

  private pan(dx: number, dy: number): void {
    const s = this.unitsPerPixel();
    const yaw = (this.current.yaw * Math.PI) / 180;
    // Screen right and screen "up" projected onto the ground.
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const pitchFactor = 1 / Math.max(0.35, Math.sin((this.current.pitch * Math.PI) / 180));
    this.desired.target.x += -dx * s * rx + dy * s * fx * pitchFactor;
    this.desired.target.z += -dx * s * rz + dy * s * fz * pitchFactor;
    clampTarget(this.desired.target, this.options.targetBounds);
    this.flying = false;
  }

  private rotate(dYaw: number, dPitch: number): void {
    if (this.options.lockRotation === true) return;
    this.desired.yaw += dYaw;
    this.desired.pitch += dPitch;
    this.clampDesired();
    this.flying = false;
  }

  private zoom(factor: number): void {
    this.desired.distance *= factor;
    this.clampDesired();
    this.flying = false;
  }

  private bindInput(): void {
    const canvas = this.canvas;
    const signal = this.listeners.signal;
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, type: e.pointerType });
      this.gesture = undefined;
      this.tapStart =
        this.pointers.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() } : undefined;
    }, { signal });
    canvas.addEventListener('pointermove', (e) => {
      const last = this.pointers.get(e.pointerId);
      if (!last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last.x = e.clientX;
      last.y = e.clientY;
      if (this.pointers.size === 1) {
        const orbit = last.type === 'mouse' && (last.button === 2 || e.shiftKey || e.ctrlKey);
        if (orbit) this.rotate(-dx * 0.3, dy * 0.2);
        else this.pan(dx, dy);
      } else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()] as [PointerInfo, PointerInfo];
        const span = Math.hypot(a.x - b.x, a.y - b.y);
        const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const g = this.gesture;
        if (g) {
          if (span > 10) this.zoom(g.span / span);
          const dAngle = ((((angle - g.angle) % 360) + 540) % 360) - 180;
          this.rotate(dAngle, (my - g.my) * 0.15);
          this.pan(mx - g.mx, 0);
        }
        this.gesture = { span, angle, mx, my };
      }
    }, { signal });
    const release = (e: PointerEvent) => {
      const tap = this.tapStart;
      if (tap && tap.id === e.pointerId && e.type === 'pointerup') {
        const moved = Math.hypot(e.clientX - tap.x, e.clientY - tap.y);
        if (moved < 6 && performance.now() - tap.t < 400) this.onTap?.(e.clientX, e.clientY);
      }
      this.tapStart = undefined;
      this.pointers.delete(e.pointerId);
      this.gesture = undefined;
    };
    canvas.addEventListener('pointerup', release, { signal });
    canvas.addEventListener('pointercancel', release, { signal });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.0012));
      },
      { passive: false, signal },
    );
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const step = 40;
      switch (e.key) {
        case 'ArrowLeft':
          this.pan(step, 0);
          break;
        case 'ArrowRight':
          this.pan(-step, 0);
          break;
        case 'ArrowUp':
          this.pan(0, step);
          break;
        case 'ArrowDown':
          this.pan(0, -step);
          break;
        case 'q':
        case 'Q':
          this.rotate(-15, 0);
          break;
        case 'e':
        case 'E':
          this.rotate(15, 0);
          break;
        case 'r':
        case 'R':
          this.rotate(0, 5);
          break;
        case 'f':
        case 'F':
          this.rotate(0, -5);
          break;
        case '+':
        case '=':
          this.zoom(0.85);
          break;
        case '-':
        case '_':
          this.zoom(1 / 0.85);
          break;
        default:
          return;
      }
      e.preventDefault();
    }, { signal });
  }
}
