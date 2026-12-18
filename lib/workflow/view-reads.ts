import { readWorkspaceCache, workspaceChangeMark, writeWorkspaceCache } from "./workspace-cache";

/**
 * Det man tittar på ligger kvar tills det nya är klart (2026-12-14): what a view reads, named so that it can be read before
 * the view is drawn. The answers go to the workspace's memory (workspace-cache.ts: one person in one company, bounded, emptied on
 * sign-out and company switch), and the view then draws them in its first frame. Used by features/kfid/use-held-view.ts; no React here.
 */
export type ViewRead<T = unknown> = {
  /** The same key as the view's own read (useWorkspaceData): the API address. */
  key: string;
  read: (signal: AbortSignal) => Promise<T>;
  /** What the answer leads to: a picture the view shows, the rows of a list that is open from the start. */
  then?: (answer: T) => readonly ViewRead[];
};
/** `then` takes the read's own answer; in a list of different reads that type is not known. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyViewRead = ViewRead<any>;

/** Everything is kept and nothing of it was read before the latest change. */
export function viewReadsReady(scope: string | null, reads: readonly AnyViewRead[]): boolean {
  return reads.every((item) => {
    const kept = readWorkspaceCache<unknown>(scope, item.key);
    return kept !== undefined && !kept.stale && (!item.then || viewReadsReady(scope, item.then(kept.value)));
  });
}

type Flight = { promise: Promise<unknown>; abort: AbortController; users: number };
const flights = new Map<string, Flight>();
/** The view that takes over a read starts a moment after the one that began it has let go; until then the read goes on. */
export const FLIGHT_GRACE_MS = 100;
// A change that was saved meanwhile begins a new read: an answer from before it is never joined.
const flightKey = (scope: string | null, key: string) => `${workspaceChangeMark()}\u0000${scope ?? ""}\u0000${key}`;

function join<T>(id: string, flight: Flight, signal: AbortSignal): Promise<T> {
  flight.users += 1;
  return new Promise<T>((resolve, reject) => {
    const release = () => {
      signal.removeEventListener("abort", leave);
      flight.users -= 1;
    };
    const leave = () => {
      release();
      reject(new DOMException("Avbruten", "AbortError"));
      setTimeout(() => {
        if (flight.users > 0 || flights.get(id) !== flight) return;
        flights.delete(id);
        flight.abort.abort();
      }, FLIGHT_GRACE_MS);
    };
    if (signal.aborted) { leave(); return; }
    signal.addEventListener("abort", leave);
    flight.promise.then((value) => { release(); resolve(value as T); }, (cause: unknown) => { release(); reject(cause as Error); });
  });
}

/** The read already on its way for this key, shared instead of made twice; null when there is none. */
export function joinViewRead<T>(scope: string | null, key: string, signal: AbortSignal): Promise<T> | null {
  const id = flightKey(scope, key);
  const flight = flights.get(id);
  return flight ? join<T>(id, flight, signal) : null;
}

function startViewRead<T>(scope: string | null, item: ViewRead<T>, signal: AbortSignal): Promise<T> {
  const id = flightKey(scope, item.key);
  let flight = flights.get(id);
  if (!flight) {
    const abort = new AbortController();
    const mark = workspaceChangeMark();
    const promise = item.read(abort.signal).then((value) => {
      // Something was saved while it was read: kept, but read again before it is trusted.
      if (!abort.signal.aborted) writeWorkspaceCache(scope, item.key, value, Date.now(), workspaceChangeMark() !== mark);
      return value;
    }).finally(() => { if (flights.get(id) === flight) flights.delete(id); });
    promise.catch(() => undefined);
    flight = { promise, abort, users: 0 };
    flights.set(id, flight);
  }
  return join<T>(id, flight, signal);
}

/**
 * Reads what is missing (or was read before the latest change) and what the answers lead to. Never rejects: a read that fails is left
 * to the view, which makes it again and says what is wrong.
 */
export async function loadViewReads(scope: string | null, reads: readonly AnyViewRead[], signal: AbortSignal): Promise<void> {
  await Promise.all(reads.map(async (item) => {
    try {
      const kept = readWorkspaceCache<unknown>(scope, item.key);
      const value = kept && !kept.stale ? kept.value : await startViewRead(scope, item, signal);
      if (item.then && !signal.aborted) await loadViewReads(scope, item.then(value), signal);
    } catch { /* the view reads it again and shows the error */ }
  }));
}

/** How long the pointer rests on a row before its view is read, and how many views in how long a time. */
export const INTENT_DELAY_MS = 120;
export const INTENT_LIMIT = 12;
export const INTENT_WINDOW_MS = 30_000;

/**
 * Förhämtning när pekaren vilar på en rad: one at a time, after a moment's rest, at most INTENT_LIMIT views in INTENT_WINDOW_MS. Another
 * row, or none, ends the one before – a click on the row has by then taken its reads over (joinViewRead).
 */
export function createReadIntent(scope: () => string | null, options: { delayMs?: number; limit?: number; windowMs?: number; now?: () => number } = {}) {
  const { delayMs = INTENT_DELAY_MS, limit = INTENT_LIMIT, windowMs = INTENT_WINDOW_MS, now = () => Date.now() } = options;
  let current: { key: string; timer: ReturnType<typeof setTimeout>; abort: AbortController } | null = null;
  let started: number[] = [];
  const stop = () => { if (current) { clearTimeout(current.timer); current.abort.abort(); current = null; } };
  return {
    stop,
    point(key: string | null, reads: () => readonly AnyViewRead[]) {
      if (current?.key === key) return;
      stop();
      if (key === null) return;
      const abort = new AbortController();
      const timer = setTimeout(() => {
        const at = now();
        started = started.filter((time) => at - time < windowMs);
        const wanted = reads();
        if (started.length >= limit || viewReadsReady(scope(), wanted)) return;
        started.push(at);
        void loadViewReads(scope(), wanted, abort.signal);
      }, delayMs);
      current = { key, timer, abort };
    },
  };
}
