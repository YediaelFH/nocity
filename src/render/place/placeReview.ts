/**
 * Integrated `?place` review route (visual reset, workstream D).
 *
 * It mounts the production `createCityScene` — never the legacy blockout — with
 * an in-memory store, review fixtures, and the composition camera anchors. The
 * note UI is not mounted on this route; `window.nocityPlace` is the capture
 * contract:
 *
 *   window.nocityPlace = { ready, show(anchorId), cameraState(), anchors() }
 *
 * `fixture=none` (default) holds no notes, so the primary scene must render with
 * zero note buildings. `fixture=notes` holds two deterministic start Entries on
 * `PLACE_FIXTURE_SITES`, so the café/apartment captures show real assembled
 * buildings in their real lots.
 *
 * Environment: `time`, `weather` and `quality` are passed to the production
 * scene. Defaults keep the product's dusk, clear, high.
 */
import { serializeEntry } from '../../core';
import type { Entry } from '../../core';
import type { RawMarkdownStore, RawMarkdownTransaction } from '../../notes';
import { createCityScene } from '../cityScene';
import type { CitySceneCameraState, CitySceneHandle } from '../cityScene';
import { familyForThread } from '../cityProjection';
import { TIMES_OF_DAY, WEATHERS } from '../environment';
import type { TimeOfDay, Weather } from '../environment';
import { compositionForArea } from '../reservedSites';
import type { AreaAddress, Site } from '../reservedSites';
import type { Quality } from '../stage';
import { buildPlaceComposition, PLACE_FIXTURE_SITES } from './composition';
import type { PlaceCameraAnchor } from './contract';

/** One camera anchor. Mirrors the composition contract's PlaceCameraAnchor. */
type AnchorState = CitySceneCameraState;

const OPENING: AreaAddress = [0, 0];

/** Clones the composition anchor table so fixture targets can be moved safely. */
function resolveAnchors(): Record<string, AnchorState> {
  const anchors: Record<string, AnchorState> = {};
  for (const [id, anchor] of Object.entries(buildPlaceComposition().anchors)) {
    const typed = anchor as PlaceCameraAnchor;
    anchors[id] = {
      target: [typed.target[0], typed.target[1], typed.target[2]],
      yaw: typed.yaw,
      pitch: typed.pitch,
      distance: typed.distance,
    };
  }
  return anchors;
}

/**
 * In-memory RawMarkdownStore with the same structural contract as the IndexedDB
 * adapter. It never touches disk; transactions snapshot, validate, then commit
 * only after the plan returns.
 */
class MemoryMarkdownStore implements RawMarkdownStore {
  private readonly records = new Map<string, string>();

  constructor(entries: readonly Entry[] = []) {
    for (const entry of entries) {
      this.records.set(entry.id, serializeEntry(entry));
    }
  }

  async add(id: string, markdown: string): Promise<void> {
    if (this.records.has(id)) {
      throw new Error(`A record with id "${id}" already exists.`);
    }
    this.records.set(id, markdown);
  }

  async listRaw(): Promise<ReadonlyArray<readonly [unknown, unknown]>> {
    return [...this.records.entries()].map(([id, markdown]) => [id, markdown] as const);
  }

  async transact<T>(plan: (transaction: RawMarkdownTransaction) => T): Promise<T> {
    const snapshot = [...this.records.entries()].map(([id, markdown]) => [id, markdown] as const);
    const pending: { id: string; markdown: string }[] = [];
    const transaction: RawMarkdownTransaction = {
      records: snapshot,
      add: (id, markdown) => {
        if (snapshot.some(([key]) => key === id) || pending.some((op) => op.id === id)) {
          throw new Error(`A record with id "${id}" already exists.`);
        }
        pending.push({ id, markdown });
      },
      replace: (id, expectedRaw, newRaw) => {
        const current = snapshot.find(([key]) => key === id);
        if (current === undefined) {
          throw new Error(`Cannot replace missing record "${id}".`);
        }
        if (current[1] !== expectedRaw) {
          throw new Error(`Record "${id}" changed since it was read.`);
        }
        pending.push({ id, markdown: newRaw });
      },
    };
    const result = plan(transaction);
    for (const op of pending) {
      this.records.set(op.id, op.markdown);
    }
    return result;
  }
}

function readChoice<T extends string>(
  params: URLSearchParams,
  name: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const value = params.get(name);
  return value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Resolves one contract fixture site key in the opening block. */
function contractSite(key: string, label: string): Site {
  const site = compositionForArea(OPENING).sites.find((candidate) => candidate.key === key);
  if (site === undefined) {
    throw new Error(`PLACE_FIXTURE_SITES.${label} = "${key}" is not an opening site.`);
  }
  return site;
}

/** First deterministic thread id of `prefix` that the product maps to `family`. */
function threadWithFamily(prefix: string, family: 'cafe' | 'apartment'): string {
  for (let index = 0; index < 128; index++) {
    const thread = `${prefix}-${index}`;
    if (familyForThread(thread) === family) {
      return thread;
    }
  }
  throw new Error(`No ${family} thread found for prefix "${prefix}".`);
}

function assertFamily(thread: string, expected: 'cafe' | 'apartment'): void {
  const actual = familyForThread(thread);
  if (actual !== expected) {
    throw new Error(`Fixture thread "${thread}" maps to ${actual}, expected ${expected}.`);
  }
}

function fixtureEntry(
  thread: string,
  title: string,
  body: string,
  created: string,
  site: Site,
): Entry {
  return {
    id: thread,
    thread,
    event: 'start',
    created,
    title,
    district: 'Loose thoughts',
    kind: 'idea',
    lot: [site.lot[0], site.lot[1]],
    body,
  };
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

/** The `window.nocityPlace` contract. */
export interface PlaceReviewApi {
  ready: boolean;
  deviceType: string;
  show(anchorId: string): void;
  cameraState(): CitySceneCameraState | null;
  anchors(): string[];
}

/** Mounts the production scene for `?place`. */
export async function createPlaceReview(canvas: HTMLCanvasElement): Promise<{ deviceType: string }> {
  const params = new URLSearchParams(window.location.search);
  const fixture = params.get('fixture') === 'notes' ? 'notes' : 'none';
  const time = readChoice<TimeOfDay>(params, 'time', TIMES_OF_DAY, 'dusk');
  const weather = readChoice<Weather>(params, 'weather', WEATHERS, 'clear');
  const quality: Quality = params.get('quality') === 'low' ? 'low' : 'high';

  const anchors = resolveAnchors();

  let store: RawMarkdownStore = new MemoryMarkdownStore();
  if (fixture === 'notes') {
    const cafeSite = contractSite(PLACE_FIXTURE_SITES.cafe, 'cafe');
    const apartmentSite = contractSite(PLACE_FIXTURE_SITES.apartment, 'apartment');
    if (cafeSite.key === apartmentSite.key) {
      throw new Error('PLACE_FIXTURE_SITES resolves the café and apartment to the same site.');
    }
    if (anchors.cafe === undefined || anchors.apartment === undefined) {
      throw new Error('The anchor table is missing the café or apartment anchor.');
    }

    const cafeThread = threadWithFamily('place-cafe', 'cafe');
    const apartmentThread = threadWithFamily('place-apartment', 'apartment');
    assertFamily(cafeThread, 'cafe');
    assertFamily(apartmentThread, 'apartment');
    store = new MemoryMarkdownStore([
      fixtureEntry(
        cafeThread,
        'Corner café',
        'A small café at the corner where the lane meets the canal.',
        '2026-12-03T18:00:00+07:00',
        cafeSite,
      ),
      fixtureEntry(
        apartmentThread,
        'Canal apartment',
        'Apartments with balconies looking over the water.',
        '2026-12-03T18:05:00+07:00',
        apartmentSite,
      ),
    ]);
  }

  // The review route never mounts the note UI; hide the note and status
  // containers so a capture never picks up UI text.
  const thoughtRoot = document.querySelector<HTMLElement>('#thought-capture');
  if (thoughtRoot !== null) thoughtRoot.style.display = 'none';
  const statusRoot = document.querySelector<HTMLElement>('#status');
  if (statusRoot !== null) statusRoot.style.display = 'none';

  let handle: CitySceneHandle | null = null;
  const api: PlaceReviewApi = {
    ready: false,
    deviceType: 'unknown',
    show: async (anchorId: string): Promise<void> => {
      const anchor = anchors[anchorId];
      if (anchor === undefined) {
        console.warn(`nocityPlace: unknown anchor "${anchorId}"`);
        return;
      }
      handle?.setCamera(anchor);
      // One rendered frame, so the capture reads the settled camera.
      await nextFrame();
    },
    cameraState: () => (handle === null ? null : handle.cameraState()),
    anchors: () => Object.keys(anchors),
  };
  (window as unknown as { nocityPlace: PlaceReviewApi }).nocityPlace = api;

  handle = await createCityScene(canvas, {
    store,
    thoughts: null,
    onStatus: () => undefined,
    time,
    weather,
    quality,
  });
  api.deviceType = handle.deviceType;
  await nextFrame();
  api.ready = true;
  return { deviceType: handle.deviceType };
}
