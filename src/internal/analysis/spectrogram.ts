import { getInstance, instantiate } from "../dsp/dsp-loader";
import type { Analyzer, AnalyzerChunk } from "./analyzer";
import { FFT_SIZE, HOP, type FrameConsumer } from "./frame-router";
import type { ViewportInteraction } from "./driver";
import {
    formatGridLabel,
    frequencyToY,
    visibleGridFrequencies,
} from "./frequency-grid";
import type { TimelineViewport } from "../viewport";

const MAX_COLS = 4000;
const NUM_BINS = 256;
const REDRAW_INTERVAL_MS = 100;
const DETAIL_REDRAW_INTERVAL_MS = 80;
const MAX_DETAIL_FRAMES = 12000;
const DETAIL_MIN_ZOOM = 1.4;
const MIN_HZ = 20;
const FLOOR_DB = -100;
const CEIL_DB = 0;
const DB_MULT = 10; // energy semantics: db = 10*log10(...)

// Per-cell 0 dB reference (linear energy): the |X_h|² that one frame of a
// full-scale Hann-windowed sine deposits into its dominant log-band cell.
// Pinned empirically (see spectrogram.test.ts MAG_REF_ENERGY calibration).
// Must stay in sync with MAG_REF_ENERGY in src/wasm/reassign.c.
const MAG_REF_ENERGY = 387920;

export type SpectrogramColorMap = "grayscale" | "inferno" | "jet" | "magma" | "viridis";

export type SpectrogramRenderOptions = {
    colorMap?: SpectrogramColorMap;
    contrast?: number;
    range?: number;
};

const DEFAULT_SPECTROGRAM_OPTIONS: Required<SpectrogramRenderOptions> = {
    colorMap: "inferno",
    contrast: 0.5,
    range: 1,
};

const INFERNO_STOPS: ReadonlyArray<readonly [number, number, number]> = [
    [0, 0, 4],
    [24, 15, 61],
    [66, 10, 104],
    [120, 28, 109],
    [171, 51, 98],
    [217, 80, 64],
    [245, 125, 21],
    [251, 192, 50],
    [252, 255, 164],
];

const MAGMA_STOPS: ReadonlyArray<readonly [number, number, number]> = [
    [0, 0, 4],
    [22, 14, 56],
    [59, 15, 112],
    [100, 26, 128],
    [140, 41, 129],
    [183, 55, 121],
    [222, 73, 104],
    [249, 112, 79],
    [254, 194, 135],
    [252, 253, 191],
];

const VIRIDIS_STOPS: ReadonlyArray<readonly [number, number, number]> = [
    [68, 1, 84],
    [72, 35, 116],
    [64, 67, 135],
    [52, 94, 141],
    [41, 120, 142],
    [32, 144, 140],
    [34, 167, 132],
    [68, 190, 112],
    [121, 209, 81],
    [253, 231, 37],
];

const JET_STOPS: ReadonlyArray<readonly [number, number, number]> = [
    [0, 0, 128],
    [0, 0, 255],
    [0, 255, 255],
    [255, 255, 0],
    [255, 0, 0],
    [128, 0, 0],
];

export function makeColorLut(options?: SpectrogramRenderOptions): Uint8ClampedArray {
    const normalized = normalizeSpectrogramOptions(options);
    const stops = colorMapStops(normalized.colorMap);
    const lut = new Uint8ClampedArray(256 * 4);
    const segments = stops.length - 1;
    for (let i = 0; i < 256; i++) {
        const t = schlickSigmoid(i / 255, normalized.contrast, normalized.range);
        const s = t * segments;
        const idx = Math.min(segments - 1, Math.floor(s));
        const f = s - idx;
        const a = stops[idx];
        const b = stops[idx + 1];
        lut[i * 4 + 0] = Math.round(a[0] + (b[0] - a[0]) * f);
        lut[i * 4 + 1] = Math.round(a[1] + (b[1] - a[1]) * f);
        lut[i * 4 + 2] = Math.round(a[2] + (b[2] - a[2]) * f);
        lut[i * 4 + 3] = 255;
    }
    return lut;
}

function normalizeSpectrogramOptions(options: SpectrogramRenderOptions | undefined): Required<SpectrogramRenderOptions> {
    const contrast = options?.contrast;
    const range = options?.range;
    return {
        colorMap: options?.colorMap ?? DEFAULT_SPECTROGRAM_OPTIONS.colorMap,
        contrast: clamp(
            typeof contrast === "number" && Number.isFinite(contrast)
                ? contrast
                : DEFAULT_SPECTROGRAM_OPTIONS.contrast,
            0.001,
            0.999,
        ),
        range: clamp(
            typeof range === "number" && Number.isFinite(range)
                ? range
                : DEFAULT_SPECTROGRAM_OPTIONS.range,
            0.05,
            8,
        ),
    };
}

function colorMapStops(colorMap: SpectrogramColorMap): ReadonlyArray<readonly [number, number, number]> {
    if (colorMap === "grayscale") return [[0, 0, 0], [255, 255, 255]];
    if (colorMap === "jet") return JET_STOPS;
    if (colorMap === "magma") return MAGMA_STOPS;
    if (colorMap === "viridis") return VIRIDIS_STOPS;
    return INFERNO_STOPS;
}

export function schlickSigmoid(t: number, a: number, r: number): number {
    let x = clamp(t * r, 0, 1);
    const pivot = clamp(a, 0.001, 0.999);
    const f0 = (1 / (1 - pivot) - 2) * (1 - 2 * x);
    if (x < 0.5) {
        x = x / (f0 + 1);
    } else {
        x = (f0 - x) / (f0 - 1);
    }
    return clamp(x, 0, 1);
}

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

export type SerializedSpectrogramOverview = {
    formatVersion: 1;
    sampleRate: number;
    durationSeconds: number;
    framesPerCol: number;
    decodedCols: number;
    totalCols: number;
    numBins: number;
    rgba: Uint8ClampedArray;
};

type WasmModule = {
    HEAPF32: Float32Array;
    HEAPU8: Uint8Array;
    _malloc(n: number): number;
    _free(p: number): void;
    _reassign_init(
        fftSize: number, hop: number,
        sampleRate: number, maxCols: number, numBins: number,
        minHz: number, framesPerCol: number,
    ): number;
    _reassign_set_frames_per_col(framesPerCol: number): void;
    _reassign_reset(): void;
    _reassign_process_frame(raw: number, frameIndex: number): number;
    _reassign_render(
        decodedCols: number,
        floorDb: number, ceilDb: number,
        ref: number, floorValue: number, dbMult: number,
        lut: number, out: number,
    ): void;
    _reassign_get_current_col(): number;
    _reassign_get_frames_in_col(): number;
    _reassign_get_max_col_touched(): number;
};

export class SpectrogramAnalyzer implements FrameConsumer, Analyzer {
    private mod: WasmModule | null = null;
    private rawPtr = 0;
    private outPtr = 0;
    private lutPtr = 0;
    private outBytes = MAX_COLS * NUM_BINS * 4;
    private framesPerCol = 1;
    private durationSeconds: number | null = null;
    private sampleRate = 0;
    private initialized = false;
    private viewport: TimelineViewport | null = null;
    private viewportInteraction: ViewportInteraction = "settled";

    private canvas: OffscreenCanvas | null = null;
    private ctx: OffscreenCanvasRenderingContext2D | null = null;
    private cssWidth = 0;
    private cssHeight = 0;
    private dpr = 1;
    private lastRedrawAt = 0;
    private lastDetailRedrawAt = 0;
    // Reusable scratch surfaces for redraw — sized once for the worst case
    // (MAX_COLS × NUM_BINS). Allocating fresh on every redraw at 10 Hz over a
    // multi-minute decode is meaningful GC pressure.
    private rgbaBuf: Uint8ClampedArray | null = null;
    private tempCanvas: OffscreenCanvas | null = null;
    private tempCtx: OffscreenCanvasRenderingContext2D | null = null;
    private cachedOverview: SerializedSpectrogramOverview | null = null;
    private monoSamples = new Float32Array(0);
    private monoSampleCount = 0;
    private analysisComplete = false;
    private detailCacheKey = "";
    private renderOptions = DEFAULT_SPECTROGRAM_OPTIONS;
    private detailCache: {
        decodedCols: number;
        framesPerCol: number;
        totalCols: number;
        rgba: Uint8ClampedArray;
    } | null = null;

    setRenderOptions(options: SpectrogramRenderOptions | undefined): void {
        const next = normalizeSpectrogramOptions(options);
        if (
            next.colorMap === this.renderOptions.colorMap &&
            next.contrast === this.renderOptions.contrast &&
            next.range === this.renderOptions.range
        ) {
            return;
        }
        this.renderOptions = next;
        this.detailCache = null;
        this.detailCacheKey = "";
        this.cachedOverview = null;
        this.updateColorLut();
        this.redraw();
    }

    setCanvas(
        canvas: OffscreenCanvas,
        cssWidth: number,
        cssHeight: number,
        dpr: number,
    ): void {
        this.canvas = canvas;
        this.applySize(cssWidth, cssHeight, dpr);
        this.redraw();
    }

    resize(cssWidth: number, cssHeight: number, dpr: number): void {
        if (!this.canvas) return;
        this.applySize(cssWidth, cssHeight, dpr);
        this.redraw();
    }

    setDuration(seconds: number, sampleRate?: number): void {
        this.durationSeconds = seconds;
        const sr = sampleRate ?? this.sampleRate;
        if (sr > 0) {
            const totalFrames = Math.ceil((seconds * sr) / HOP);
            this.framesPerCol = Math.max(1, Math.ceil(totalFrames / MAX_COLS));
        }
        if (this.initialized && this.mod) {
            this.mod._reassign_set_frames_per_col(this.framesPerCol);
        }
        this.redraw();
    }

    setViewport(
        viewport: TimelineViewport,
        interaction: ViewportInteraction = "settled",
    ): void {
        this.viewport = viewport;
        this.viewportInteraction = interaction;
        this.redraw();
    }

    hydrate(data: SerializedSpectrogramOverview): void {
        if (data.formatVersion !== 1 || data.numBins !== NUM_BINS) return;
        this.cachedOverview = data;
        if (this.sampleRate <= 0) this.sampleRate = data.sampleRate;
        if (this.durationSeconds === null) this.durationSeconds = data.durationSeconds;
        this.redraw();
    }

    init(sampleRate: number): void {
        this.sampleRate = sampleRate;
        this.analysisComplete = false;
        this.detailCache = null;
        this.detailCacheKey = "";
        this.monoSamples = new Float32Array(0);
        this.monoSampleCount = 0;
        if (this.durationSeconds !== null) {
            const totalFrames = Math.ceil((this.durationSeconds * sampleRate) / HOP);
            this.framesPerCol = Math.max(1, Math.ceil(totalFrames / MAX_COLS));
        }
        this.ensureWasm(sampleRate);
        if (this.mod && this.initialized) {
            this.mod._reassign_reset();
            this.mod._reassign_set_frames_per_col(this.framesPerCol);
        }
    }

    feed(chunk: AnalyzerChunk): void {
        this.appendMonoSamples(chunk.channelData);
    }

    onFrame(frame: Float32Array, frameIndex: number, sampleRate: number): void {
        if (!this.initialized || !this.mod) return;
        if (sampleRate !== this.sampleRate) {
            // Sample rate changed mid-stream: reinit. Rare in practice (would
            // require switching files); decode resets the whole worker anyway.
            this.sampleRate = sampleRate;
            this.ensureWasm(sampleRate);
            this.mod._reassign_reset();
            this.mod._reassign_set_frames_per_col(this.framesPerCol);
        }
        const mod = this.mod;
        mod.HEAPF32.set(frame, this.rawPtr >> 2);
        mod._reassign_process_frame(this.rawPtr, frameIndex);
        this.maybeRedraw();
    }

    finalize(): void {
        this.cachedOverview = this.makeOverviewFromCurrent();
        this.analysisComplete = true;
        this.redraw();
    }

    serialize(): SerializedSpectrogramOverview | null {
        if (this.cachedOverview) return this.cachedOverview;
        return this.makeOverviewFromCurrent();
    }

    private makeOverviewFromCurrent(): SerializedSpectrogramOverview | null {
        const mod = this.mod;
        if (!mod || !this.initialized || this.durationSeconds === null) return null;
        const decodedCols = this.decodedCols();
        if (decodedCols <= 0) return null;
        this.renderToOut(decodedCols);
        const rgbaBytes = decodedCols * NUM_BINS * 4;
        const rgba = new Uint8ClampedArray(rgbaBytes);
        rgba.set(mod.HEAPU8.subarray(this.outPtr, this.outPtr + rgbaBytes));
        return {
            formatVersion: 1,
            sampleRate: this.sampleRate,
            durationSeconds: this.durationSeconds,
            framesPerCol: this.framesPerCol,
            decodedCols,
            totalCols: this.totalColsForLayout(decodedCols),
            numBins: NUM_BINS,
            rgba,
        };
    }

    dispose(): void {
        if (this.mod) {
            if (this.rawPtr) this.mod._free(this.rawPtr);
            if (this.outPtr) this.mod._free(this.outPtr);
            if (this.lutPtr) this.mod._free(this.lutPtr);
        }
        this.rawPtr = 0;
        this.outPtr = 0;
        this.lutPtr = 0;
        this.initialized = false;
        this.mod = null;
    }

    private ensureWasm(sampleRate: number): void {
        if (!this.mod) {
            // Caller must have awaited instantiate() before any DSP use; same
            // contract as createFft / createLoudness.
            this.mod = getInstance() as WasmModule;
        }
        const mod = this.mod;
        if (!this.rawPtr) {
            this.rawPtr = mod._malloc(FFT_SIZE * 4);
            if (!this.rawPtr) throw new Error("spectrogram raw _malloc failed");
        }
        if (!this.outPtr) {
            this.outPtr = mod._malloc(this.outBytes);
            if (!this.outPtr) throw new Error("spectrogram out _malloc failed");
        }
        if (!this.lutPtr) {
            const lut = makeColorLut(this.renderOptions);
            this.lutPtr = mod._malloc(lut.length);
            if (!this.lutPtr) throw new Error("spectrogram lut _malloc failed");
            mod.HEAPU8.set(lut, this.lutPtr);
        }
        mod._reassign_init(
            FFT_SIZE, HOP,
            sampleRate, MAX_COLS, NUM_BINS,
            MIN_HZ, this.framesPerCol,
        );
        this.initialized = true;
    }

    private updateColorLut(): void {
        if (!this.mod || !this.lutPtr) return;
        this.mod.HEAPU8.set(makeColorLut(this.renderOptions), this.lutPtr);
    }

    private applySize(w: number, h: number, ratio: number): void {
        if (!this.canvas) return;
        this.cssWidth = w;
        this.cssHeight = h;
        this.dpr = ratio;
        this.canvas.width = Math.max(1, Math.round(w * ratio));
        this.canvas.height = Math.max(1, Math.round(h * ratio));
        this.ctx = this.canvas.getContext("2d");
    }

    private maybeRedraw(): void {
        if (!this.ctx) return;
        const now = performance.now();
        if (now - this.lastRedrawAt < REDRAW_INTERVAL_MS) return;
        this.lastRedrawAt = now;
        this.redraw();
    }

    private redraw(): void {
        const ctx = this.ctx;
        const mod = this.mod;
        if (!ctx) return;
        if (this.cssWidth <= 0 || this.cssHeight <= 0) return;
        if (!mod || !this.initialized) {
            this.drawCachedOverview();
            return;
        }
        if (this.drawDetailIfAvailable()) return;
        if (this.cachedOverview) {
            this.drawCachedOverview();
            return;
        }

        const decodedCols = this.decodedCols();
        if (decodedCols <= 0) {
            ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
            return;
        }

        const layout = this.layoutCols(decodedCols);
        const totalCols = layout.totalCols;
        const cssDecodedW = (layout.sourceWidthCols / Math.max(1, layout.visibleCols)) * this.cssWidth;
        const cssH = this.cssHeight;
        const offsetW = Math.max(1, Math.round(cssDecodedW * this.dpr));
        const offsetH = Math.max(1, Math.round(cssH * this.dpr));

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.cssWidth * this.dpr, this.cssHeight * this.dpr);
        ctx.restore();

        this.renderToOut(decodedCols);

        const rgbaBytes = decodedCols * NUM_BINS * 4;
        if (!this.rgbaBuf) {
            this.rgbaBuf = new Uint8ClampedArray(MAX_COLS * NUM_BINS * 4);
        }
        const bufView = new Uint8ClampedArray(
            this.rgbaBuf.buffer as ArrayBuffer,
            0,
            rgbaBytes,
        );
        bufView.set(mod.HEAPU8.subarray(this.outPtr, this.outPtr + rgbaBytes));
        const imgData = new ImageData(bufView, decodedCols, NUM_BINS);

        if (!this.tempCanvas) {
            this.tempCanvas = new OffscreenCanvas(MAX_COLS, NUM_BINS);
            this.tempCtx = this.tempCanvas.getContext("2d");
        }
        if (!this.tempCtx) return;
        this.tempCtx.putImageData(imgData, 0, 0);

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "low";
        ctx.drawImage(
            this.tempCanvas,
            layout.sourceStartCol, 0, layout.sourceWidthCols, NUM_BINS,
            0, 0, offsetW, offsetH,
        );
        ctx.restore();

        this.drawGrid();
    }

    private drawDetailIfAvailable(): boolean {
        const detail = this.detailWindow();
        if (!detail) return false;
        const now = performance.now();
        if (
            !this.detailCache ||
            this.detailCacheKey !== detail.key ||
            now - this.lastDetailRedrawAt >= DETAIL_REDRAW_INTERVAL_MS
        ) {
            this.detailCache = this.renderDetail(detail);
            this.detailCacheKey = detail.key;
            this.lastDetailRedrawAt = now;
        }
        if (!this.detailCache) return false;
        this.drawRgbaCols(
            this.detailCache.rgba,
            this.detailCache.decodedCols,
            {
                visibleCols: this.detailCache.totalCols,
                sourceStartCol: 0,
                sourceWidthCols: this.detailCache.decodedCols,
            },
        );
        this.drawGrid();
        return true;
    }

    private drawCachedOverview(): void {
        const ctx = this.ctx;
        const cached = this.cachedOverview;
        if (!ctx || !cached) return;
        if (this.cssWidth <= 0 || this.cssHeight <= 0) return;
        const layout = this.layoutCols(cached.decodedCols, cached.totalCols);
        const cssDecodedW = (layout.sourceWidthCols / Math.max(1, layout.visibleCols)) * this.cssWidth;
        const offsetW = Math.max(1, Math.round(cssDecodedW * this.dpr));
        const offsetH = Math.max(1, Math.round(this.cssHeight * this.dpr));

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.cssWidth * this.dpr, this.cssHeight * this.dpr);
        ctx.restore();

        const rgba = new Uint8ClampedArray(cached.rgba.length);
        rgba.set(cached.rgba);
        const imgData = new ImageData(rgba, cached.decodedCols, NUM_BINS);
        if (!this.tempCanvas) {
            this.tempCanvas = new OffscreenCanvas(MAX_COLS, NUM_BINS);
            this.tempCtx = this.tempCanvas.getContext("2d");
        }
        if (!this.tempCtx) return;
        this.tempCtx.putImageData(imgData, 0, 0);

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "low";
        ctx.drawImage(
            this.tempCanvas,
            layout.sourceStartCol, 0, layout.sourceWidthCols, NUM_BINS,
            0, 0, offsetW, offsetH,
        );
        ctx.restore();

        this.drawGrid();
    }

    private drawRgbaCols(
        rgba: Uint8ClampedArray,
        cols: number,
        layout: {
            visibleCols: number;
            sourceStartCol: number;
            sourceWidthCols: number;
        },
    ): void {
        const ctx = this.ctx;
        if (!ctx) return;
        const cssDecodedW = (layout.sourceWidthCols / Math.max(1, layout.visibleCols)) * this.cssWidth;
        const offsetW = Math.max(1, Math.round(cssDecodedW * this.dpr));
        const offsetH = Math.max(1, Math.round(this.cssHeight * this.dpr));

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, this.cssWidth * this.dpr, this.cssHeight * this.dpr);
        ctx.restore();

        const imgRgba = new Uint8ClampedArray(rgba.length);
        imgRgba.set(rgba);
        const imgData = new ImageData(imgRgba, cols, NUM_BINS);
        if (!this.tempCanvas) {
            this.tempCanvas = new OffscreenCanvas(MAX_COLS, NUM_BINS);
            this.tempCtx = this.tempCanvas.getContext("2d");
        }
        if (!this.tempCtx) return;
        this.tempCtx.putImageData(imgData, 0, 0);

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "low";
        ctx.drawImage(
            this.tempCanvas,
            layout.sourceStartCol, 0, layout.sourceWidthCols, NUM_BINS,
            0, 0, offsetW, offsetH,
        );
        ctx.restore();
    }

    private detailWindow(): {
        key: string;
        startFrame: number;
        endFrame: number;
        framesPerCol: number;
        decodedCols: number;
    } | null {
        const viewport = this.viewport;
        if (!viewport || this.sampleRate <= 0 || this.monoSampleCount < FFT_SIZE) return null;
        if (this.viewportInteraction !== "settled") return null;
        if (!this.analysisComplete) return null;
        if (!this.cachedOverview) return null;
        const totalSamples = Math.max(1, viewport.totalSamples);
        const visibleSamples = Math.max(1, viewport.endSample - viewport.startSample);
        if (totalSamples / visibleSamples < DETAIL_MIN_ZOOM) return null;
        const startFrame = Math.max(
            0,
            Math.floor(Math.max(0, viewport.startSample - FFT_SIZE) / HOP),
        );
        const maxFrameExclusive = Math.max(
            0,
            Math.floor((this.monoSampleCount - FFT_SIZE) / HOP) + 1,
        );
        const endFrame = Math.min(
            maxFrameExclusive,
            Math.ceil(viewport.endSample / HOP),
        );
        const visibleFrames = endFrame - startFrame;
        if (visibleFrames <= 0 || visibleFrames > MAX_DETAIL_FRAMES) return null;
        const targetCols = Math.max(1, Math.min(MAX_COLS, Math.ceil(this.cssWidth * this.dpr)));
        const framesPerCol = Math.max(1, Math.ceil(visibleFrames / targetCols));
        const decodedCols = Math.max(1, Math.ceil(visibleFrames / framesPerCol));
        return {
            key: `${startFrame}:${endFrame}:${framesPerCol}:${this.cssWidth}:${this.cssHeight}:${this.dpr}`,
            startFrame,
            endFrame,
            framesPerCol,
            decodedCols,
        };
    }

    private renderDetail(detail: {
        startFrame: number;
        endFrame: number;
        framesPerCol: number;
        decodedCols: number;
    }): {
        decodedCols: number;
        framesPerCol: number;
        totalCols: number;
        rgba: Uint8ClampedArray;
    } | null {
        const mod = this.mod;
        if (!mod) return null;
        mod._reassign_reset();
        mod._reassign_set_frames_per_col(detail.framesPerCol);
        const raw = mod.HEAPF32.subarray(
            this.rawPtr >> 2,
            (this.rawPtr >> 2) + FFT_SIZE,
        );
        for (let frameIndex = detail.startFrame; frameIndex < detail.endFrame; frameIndex++) {
            const frameStart = frameIndex * HOP;
            raw.set(this.monoSamples.subarray(frameStart, frameStart + FFT_SIZE));
            mod._reassign_process_frame(this.rawPtr, frameIndex - detail.startFrame);
        }
        this.renderToOut(detail.decodedCols, detail.framesPerCol);
        const rgbaBytes = detail.decodedCols * NUM_BINS * 4;
        const rgba = new Uint8ClampedArray(rgbaBytes);
        rgba.set(mod.HEAPU8.subarray(this.outPtr, this.outPtr + rgbaBytes));
        return {
            decodedCols: detail.decodedCols,
            framesPerCol: detail.framesPerCol,
            totalCols: detail.decodedCols,
            rgba,
        };
    }

    private appendMonoSamples(channels: Float32Array[]): void {
        const numChannels = channels.length;
        if (numChannels === 0) return;
        const sampleCount = channels[0]?.length ?? 0;
        if (sampleCount === 0) return;
        this.ensureMonoCapacity(this.monoSampleCount + sampleCount);
        const inv = 1 / numChannels;
        for (let i = 0; i < sampleCount; i++) {
            let sum = 0;
            for (let c = 0; c < numChannels; c++) sum += channels[c][i];
            this.monoSamples[this.monoSampleCount + i] = sum * inv;
        }
        this.monoSampleCount += sampleCount;
    }

    private ensureMonoCapacity(required: number): void {
        if (required <= this.monoSamples.length) return;
        const nextCapacity = Math.max(
            required,
            this.monoSamples.length === 0 ? 16384 : this.monoSamples.length * 2,
        );
        const next = new Float32Array(nextCapacity);
        next.set(this.monoSamples.subarray(0, this.monoSampleCount));
        this.monoSamples = next;
    }

    private decodedCols(): number {
        const mod = this.mod;
        if (!mod) return 0;
        const nominalCol = mod._reassign_get_current_col();
        const framesInCol = mod._reassign_get_frames_in_col();
        const maxTouched = mod._reassign_get_max_col_touched();
        return Math.max(
            nominalCol + (framesInCol > 0 ? 1 : 0),
            maxTouched + 1,
        );
    }

    private renderToOut(decodedCols: number, framesPerCol = this.framesPerCol): void {
        const mod = this.mod;
        if (!mod) return;
        const ref = framesPerCol * MAG_REF_ENERGY;
        const floorValue = ref * Math.pow(10, FLOOR_DB / DB_MULT);
        mod._reassign_render(
            decodedCols,
            FLOOR_DB, CEIL_DB,
            ref, floorValue, DB_MULT,
            this.lutPtr, this.outPtr,
        );
    }

    private drawGrid(): void {
        const ctx = this.ctx;
        if (!ctx) return;
        if (this.sampleRate <= 0) return;
        if (this.cssWidth <= 0 || this.cssHeight <= 0) return;

        const freqs = visibleGridFrequencies(this.sampleRate);
        if (freqs.length === 0) return;

        ctx.save();
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

        ctx.globalCompositeOperation = "difference";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.25;
        for (const hz of freqs) {
            const y = frequencyToY(hz, this.cssHeight, this.sampleRate);
            if (y === null) continue;
            const py = Math.round(y) + 0.5;
            ctx.beginPath();
            ctx.moveTo(0, py);
            ctx.lineTo(this.cssWidth, py);
            ctx.stroke();
        }

        ctx.globalAlpha = 1;
        ctx.fillStyle = "#ffffff";
        ctx.font = "7px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textBaseline = "middle";
        const inset = 4;
        for (const hz of freqs) {
            const y = frequencyToY(hz, this.cssHeight, this.sampleRate);
            if (y === null) continue;
            const label = formatGridLabel(hz);
            ctx.textAlign = "left";
            ctx.fillText(label, inset, y);
            ctx.textAlign = "right";
            ctx.fillText(label, this.cssWidth - inset, y);
        }

        ctx.restore();
    }

    private totalColsForLayout(decodedCols: number): number {
        if (this.durationSeconds === null || this.sampleRate <= 0) {
            return decodedCols;
        }
        const totalFrames = Math.ceil((this.durationSeconds * this.sampleRate) / HOP);
        const totalCols = Math.min(MAX_COLS, Math.ceil(totalFrames / this.framesPerCol));
        return Math.max(decodedCols, totalCols);
    }

    private layoutCols(decodedCols: number, knownTotalCols?: number): {
        totalCols: number;
        visibleCols: number;
        sourceStartCol: number;
        sourceWidthCols: number;
    } {
        const totalCols = knownTotalCols ?? this.totalColsForLayout(decodedCols);
        if (!this.viewport || this.sampleRate <= 0) {
            return {
                totalCols,
                visibleCols: totalCols,
                sourceStartCol: 0,
                sourceWidthCols: decodedCols,
            };
        }
        const totalSamples = Math.max(1, this.viewport.totalSamples);
        const startRatio = this.viewport.startSample / totalSamples;
        const endRatio = this.viewport.endSample / totalSamples;
        const visibleCols = Math.max(1, Math.round((endRatio - startRatio) * totalCols));
        const sourceStartCol = Math.max(
            0,
            Math.min(decodedCols - 1, Math.floor(startRatio * totalCols)),
        );
        const sourceEndCol = Math.max(
            sourceStartCol + 1,
            Math.min(decodedCols, Math.ceil(endRatio * totalCols)),
        );
        return {
            totalCols,
            visibleCols,
            sourceStartCol,
            sourceWidthCols: sourceEndCol - sourceStartCol,
        };
    }
}

export async function ensureSpectrogramDspReady(): Promise<void> {
    await instantiate();
}
