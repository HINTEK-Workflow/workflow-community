/**
 * The chat's answer as a stream of JSON lines (application/x-ndjson), with a sign of life (2026-12-21). While a tool or the model
 * works, nothing is written for a while, and a server in between that sees a silent connection closes it: the person then got an
 * error although the answer was on its way. An empty line goes out whenever the stream has been quiet for `quietMs`. The panel (also
 * an older one that is open) skips empty lines, so nothing on the screen depends on it.
 */
export const STREAM_QUIET_MS = 15_000;

export type StreamSend = (event: Record<string, unknown>) => void;

export function answerStream(run: (send: StreamSend) => Promise<void>, quietMs = STREAM_QUIET_MS): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let open = true;
  const end = () => { open = false; clearTimeout(timer); };
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (line: string) => {
        if (!open) return;
        try { controller.enqueue(encoder.encode(line)); } catch { end(); return; }
        clearTimeout(timer);
        timer = setTimeout(() => write("\n"), quietMs);
      };
      write("\n");
      try { await run((event) => write(`${JSON.stringify(event)}\n`)); }
      finally { if (open) { end(); try { controller.close(); } catch { /* the person already left */ } } }
    },
    cancel: end,
  });
}
