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
import type { WaveformColorMode, WaveformSectionRange } from "./analysis/waveform-peaks";
import type { SpectrogramRenderOptions } from "./analysis/spectrogram";

export type Waveform = {
    destroy(): void;
    worker: AnalysisWorker;
    setColorMode(colorMode: WaveformColorMode): void;
    setSections(sections: WaveformSectionRange[]): void;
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
    colorMode: WaveformColorMode = "solid",
    sections: WaveformSectionRange[] = [],
    spectrogramOptions: SpectrogramRenderOptions = {},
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
            sampleLineColor: sampleLineColorForElement(seekBarEl),
            waveformColorMode: colorMode,
            waveformSections: sections,
            spectrogramOptions,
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

    const unsubscribeTheme = subscribeTheme((t) => {
        worker.postMessage({
            type: "theme",
            theme: t,
        });
        postWaveformStyle();
    });

    const postWaveformStyle = () => {
        worker.postMessage({
            type: "waveform-style",
            sampleLineColor: sampleLineColorForElement(seekBarEl),
            waveformColorMode: colorMode,
            waveformSections: sections,
        });
    };

    const root = seekBarEl.closest<HTMLElement>(".wr-player") ?? seekBarEl;
    const styleObserver = new MutationObserver(postWaveformStyle);
    styleObserver.observe(root, {
        attributes: true,
        attributeFilter: ["class", "style"],
    });
    if (root !== seekBarEl) {
        styleObserver.observe(seekBarEl, {
            attributes: true,
            attributeFilter: ["class", "style"],
        });
    }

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
            postWaveformStyle();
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
        postWaveformStyle();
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
        setColorMode(nextColorMode) {
            colorMode = nextColorMode;
            postWaveformStyle();
        },
        setSections(nextSections) {
            sections = nextSections;
            postWaveformStyle();
        },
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
            styleObserver.disconnect();
            unsubscribeTheme();
            unsubscribeBus();
            worker.removeEventListener("message", onWorkerMessage);
            worker.terminate();
        },
    };
}

function sampleLineColorForElement(element: HTMLElement): string {
    const background = getComputedStyle(element).backgroundColor;
    const rgb = parseRgb(background);
    if (!rgb) return "#111111";
    const luminance = relativeLuminance(rgb.r, rgb.g, rgb.b);
    return luminance < 0.45 ? "#ffffff" : "#111111";
}

function parseRgb(color: string): { r: number; g: number; b: number } | null {
    const match = color.match(/rgba?\(([^)]+)\)/);
    if (!match) return null;
    const parts = match[1].split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length < 3 || parts.some((part) => !Number.isFinite(part))) return null;
    return {
        r: clampByte(parts[0]),
        g: clampByte(parts[1]),
        b: clampByte(parts[2]),
    };
}

function relativeLuminance(r: number, g: number, b: number): number {
    return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function srgbToLinear(value: number): number {
    const channel = value / 255;
    return channel <= 0.03928
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
}

function clampByte(value: number): number {
    return Math.max(0, Math.min(255, value));
}
