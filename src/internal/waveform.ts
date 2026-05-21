import {
    createAnalysisWorker,
    type AnalysisWorker,
} from "./analysis-worker-factory";
import { type AudioFormat } from "./audio-formats";
import { getTheme, subscribeTheme } from "./theme";
import type { ChunkStore } from "./chunk-store";
import type { ChunkBus, ChunkEvent } from "./chunk-bus";
import type { ChunkLoader } from "./chunk-loader";
import type { ViewportInteraction } from "./seek-bar";
import {
    createAnalysisCacheStore,
    estimateSpectrogramBytes,
    estimateWaveformBytes,
    makeAnalysisCacheKey,
    type AnalysisCacheConfig,
    type AnalysisCacheKeyInput,
} from "./analysis-cache";
import type { TimelineViewport } from "./viewport";

export type Waveform = {
    destroy(): void;
    worker: AnalysisWorker;
    setViewport(
        viewport: TimelineViewport,
        interaction?: ViewportInteraction,
    ): void;
};

export async function createWaveform(
    chunkStore: ChunkStore,
    chunkBus: ChunkBus,
    loader: Pick<ChunkLoader, "request">,
    format: AudioFormat | null,
    seekBarEl: HTMLElement,
    durationSeconds: number | null,
    durationExact: boolean,
    cache?: {
        config: AnalysisCacheConfig;
        keyInput: AnalysisCacheKeyInput;
    },
): Promise<Waveform> {
    // transferControlToOffscreen can only be called once per HTMLCanvasElement.
    // Replace the existing #waveform with a fresh canvas so subsequent loads
    // don't hit InvalidStateError on the second transfer.
    const oldCanvas = seekBarEl.querySelector<HTMLCanvasElement>("#waveform");
    if (!oldCanvas) throw new Error("#waveform canvas missing");
    const canvas = document.createElement("canvas");
    canvas.id = "waveform";
    oldCanvas.replaceWith(canvas);

    const worker = await createAnalysisWorker();
    const offscreen = canvas.transferControlToOffscreen();
    const initSize = canvas.getBoundingClientRect();
    worker.postMessage(
        {
            type: "init",
            canvas: offscreen,
            cssWidth: initSize.width,
            cssHeight: initSize.height,
            dpr: window.devicePixelRatio,
            sizeBytes: chunkStore.totalSize,
            format,
            durationSeconds,
            durationExact,
            theme: getTheme(),
        },
        [offscreen],
    );

    const cacheStore = cache ? createAnalysisCacheStore(cache.config) : null;
    const cacheKey = cache ? makeAnalysisCacheKey(cache.keyInput) : null;
    const cacheNamespace = cache?.config.namespace;
    if (cacheStore && cacheKey) {
        const entry = await cacheStore.load(cacheKey);
        if (entry?.waveform || entry?.spectrogram) {
            const spectrogram = entry.spectrogram &&
                entry.spectrogram.decodedCols >= entry.spectrogram.totalCols * 0.98
                ? entry.spectrogram
                : undefined;
            worker.postMessage({
                type: "hydrate-analysis",
                waveform: entry.waveform,
                spectrogram,
            });
        }
    }

    // Forward already-loaded chunks at init time, then each subsequent arrival
    // via the chunk bus.
    const total = chunkStore.totalSize;
    const gaps = chunkStore.gaps(0, total);
    let cursor = 0;
    for (const [gs, ge] of gaps) {
        if (cursor < gs) postRange(cursor, gs);
        cursor = ge;
    }
    if (cursor < total) postRange(cursor, total);

    async function postRange(start: number, end: number): Promise<void> {
        const bytes = await chunkStore.read(start, end);
        worker.postMessage({
            type: "chunk",
            start,
            blob: new Blob([bytes as BlobPart]),
        });
    }

    const unsubscribeBus = chunkBus.subscribe((ev?: ChunkEvent) => {
        if (!ev) return;
        worker.postMessage({ type: "chunk", start: ev.start, blob: ev.blob });
    });

    const onWorkerMessage = (e: MessageEvent) => {
        const data = e.data;
        if (data && data.type === "request-range") {
            loader.request(data.start as number, data.end as number);
        } else if (data && data.type === "analysis-cache" && cacheStore && cacheKey && cacheNamespace) {
            const waveform = data.waveform;
            const spectrogram = data.spectrogram;
            void cacheStore.save({
                key: cacheKey,
                namespace: cacheNamespace,
                bytes: estimateWaveformBytes(waveform) + estimateSpectrogramBytes(spectrogram),
                waveform,
                spectrogram,
            });
        }
    };
    worker.addEventListener("message", onWorkerMessage);

    const unsubscribeTheme = subscribeTheme((t) =>
        worker.postMessage({ type: "theme", theme: t }),
    );

    let pendingResizeRaf = 0;
    const ro = new ResizeObserver(() => {
        if (pendingResizeRaf !== 0) return;
        pendingResizeRaf = requestAnimationFrame(() => {
            pendingResizeRaf = 0;
            const r = canvas.getBoundingClientRect();
            worker.postMessage({
                type: "resize",
                cssWidth: r.width,
                cssHeight: r.height,
                dpr: window.devicePixelRatio,
            });
        });
    });
    ro.observe(canvas);

    let dprMql: MediaQueryList | null = null;
    const onDprChange = () => {
        const r = canvas.getBoundingClientRect();
        worker.postMessage({
            type: "resize",
            cssWidth: r.width,
            cssHeight: r.height,
            dpr: window.devicePixelRatio,
        });
        watchDpr();
    };
    const watchDpr = () => {
        dprMql?.removeEventListener("change", onDprChange);
        dprMql = window.matchMedia(
            `(resolution: ${window.devicePixelRatio}dppx)`,
        );
        dprMql.addEventListener("change", onDprChange);
    };
    watchDpr();

    return {
        worker,
        setViewport(viewport, interaction = "settled") {
            worker.postMessage({ type: "viewport", viewport, interaction });
        },
        destroy() {
            ro.disconnect();
            if (pendingResizeRaf !== 0) {
                cancelAnimationFrame(pendingResizeRaf);
                pendingResizeRaf = 0;
            }
            dprMql?.removeEventListener("change", onDprChange);
            unsubscribeTheme();
            unsubscribeBus();
            worker.removeEventListener("message", onWorkerMessage);
            worker.terminate();
        },
    };
}
