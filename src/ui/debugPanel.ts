/**
 * Debug controls for the visual spike and the gallery: time of day, weather,
 * quality tier, and an FPS readout. Development tooling, not product UI.
 */
import { TIMES_OF_DAY, WEATHERS } from '../render/environment';
import type { TimeOfDay, Weather } from '../render/environment';
import type { Quality, Stage } from '../render/stage';

const LABELS: Record<string, string> = {
  morning: 'Morning',
  midday: 'Midday',
  dusk: 'Dusk',
  night: 'Night',
  clear: 'Clear',
  rain: 'Rain',
  high: 'High',
  low: 'Low',
};

export interface DebugPanelOptions {
  /** Extra text after the FPS, such as the draw call count. */
  info?: () => string;
  /** Extra buttons: label and action. */
  actions?: { label: string; run: () => void }[];
  onQualityChange?: (quality: Quality) => void;
}

export function createDebugPanel(stage: Stage, options: DebugPanelOptions = {}): HTMLElement {
  const panel = document.createElement('div');
  panel.className = 'debug-panel';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Visual spike controls');

  const groups: { name: string; values: readonly string[]; current: () => string; set: (v: string) => void }[] = [
    {
      name: 'Time',
      values: TIMES_OF_DAY,
      current: () => stage.env.time,
      set: (v) => stage.setEnvironment(v as TimeOfDay, stage.env.weather),
    },
    {
      name: 'Weather',
      values: WEATHERS,
      current: () => stage.env.weather,
      set: (v) => stage.setEnvironment(stage.env.time, v as Weather),
    },
    {
      name: 'Quality',
      values: ['high', 'low'],
      current: () => stage.quality,
      set: (v) => {
        stage.setQuality(v as Quality);
        options.onQualityChange?.(v as Quality);
      },
    },
  ];

  const buttons: { button: HTMLButtonElement; group: (typeof groups)[number]; value: string }[] = [];
  const sync = () => {
    for (const { button, group, value } of buttons)
      button.setAttribute('aria-pressed', String(group.current() === value));
  };
  for (const group of groups) {
    const row = document.createElement('div');
    row.className = 'debug-row';
    const label = document.createElement('span');
    label.className = 'debug-label';
    label.textContent = group.name;
    row.appendChild(label);
    for (const value of group.values) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = LABELS[value] ?? value;
      button.addEventListener('click', () => {
        group.set(value);
        sync();
      });
      buttons.push({ button, group, value });
      row.appendChild(button);
    }
    panel.appendChild(row);
  }
  if (options.actions?.length) {
    const row = document.createElement('div');
    row.className = 'debug-row';
    for (const action of options.actions) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = action.label;
      button.addEventListener('click', action.run);
      row.appendChild(button);
    }
    panel.appendChild(row);
  }
  const readout = document.createElement('div');
  readout.className = 'debug-readout';
  readout.setAttribute('aria-live', 'off');
  panel.appendChild(readout);
  sync();

  let elapsed = 0;
  stage.onUpdate((dt) => {
    elapsed += dt;
    if (elapsed < 0.5) return;
    elapsed = 0;
    const extra = options.info ? ` · ${options.info()}` : '';
    readout.textContent = `${stage.fps.toFixed(0)} fps · ${stage.deviceType} · ${stage.quality}${extra}`;
  });
  document.body.appendChild(panel);
  return panel;
}
