import type { Analyzer, AnalyzerChunk } from "./analyzer";
import {
    bandEnergyToFillStyle,
    waveformPalette,
    type Theme,
    type WaveformPalette,
} from "./band-shading";
import type { WaveformBandEnergyAnalyzer } from "./waveform-band-energy";
import {
    WaveformPyramid,
    type SerializedWaveformPyramid,
} from "./waveform-pyramid";
import type { TimelineViewport } from "../viewport";
import type { ViewportInteraction } from "./driver";

export type WaveformColorMode = "frequency" | "sections" | "solid";

export type WaveformSectionRange = {
    id: string | number;
    startSeconds?: number;
    endSeconds?: number;
    startNormalized?: number;
    endNormalized?: number;
    color: string;
};

const BASE_SAMPLES_PER_BUCKET = 32;
const REDRAW_INTERVAL_MS = 100;
const LINE_RENDER_SAMPLES_PER_PIXEL = 48;
const SAMPLE_DOT_MIN_SPACING_PX = 7;
const SAMPLE_CURVE_LINE_WIDTH = 1.5;
const MAX_SAMPLE_POINTS = 120000;

export class WaveformPeaksAnalyzer implements Analyzer {
    private pyramid = new WaveformPyramid(BASE_SAMPLES_PER_BUCKET);
    private sampleRate = 0;
    private sampleChannels: Float32Array[] = [];
    private sampleCapacity = 0;
    private totalSamples = 0;
    private decodedSamples = 0;
    private hydratedPyramid = false;
    private canvas: OffscreenCanvas | null = null;
    private ctx: OffscreenCanvasRenderingContext2D | null = null;
    private cssWidth = 0;
    private cssHeight = 0;
    private dpr = 1;
    private durationSeconds: number | null = null;
    private viewport: TimelineViewport | null = null;
    private viewportInteraction: ViewportInteraction = "settled";
    private lastRedrawAt = 0;
    private palette: WaveformPalette = waveformPalette("light");
    private sampleLineColor = "#111111";
    private colorMode: WaveformColorMode = "solid";
    private sections: WaveformSectionRange[] = [];

    constructor(private bandEnergy?: WaveformBandEnergyAnalyzer) {}

    setTheme(theme: Theme): void {
        const next = waveformPalette(theme);
        if (next === this.palette) return;
        this.palette = next;
        this.redraw();
    }

    setSampleLineColor(color: string): void {
        if (color === this.sampleLineColor) return;
        this.sampleLineColor = color;
        this.redraw();
    }

    setColorMode(mode: WaveformColorMode): void {
        if (mode === this.colorMode) return;
        this.colorMode = mode;
        this.redraw();
    }

    setSections(sections: WaveformSectionRange[]): void {
        this.sections = normalizeSections(sections);
        this.redraw();
    }

    get peakCount(): number {
        return this.pyramid.baseCount;
    }

    minAt(i: number): number {
        return this.pyramid.levels[0]?.peaks.minAt(i) ?? 0;
    }

    maxAt(i: number): number {
        return this.pyramid.levels[0]?.peaks.maxAt(i) ?? 0;
    }

    serialize(): SerializedWaveformPyramid {
        return this.pyramid.serialize();
    }

    hydrate(data: SerializedWaveformPyramid): void {
        const next = WaveformPyramid.deserialize(data);
        if (!next) return;
        this.pyramid = next;
        this.sampleRate = next.sampleRate;
        this.totalSamples = next.totalSamples;
        this.decodedSamples = 0;
        this.hydratedPyramid = true;
        if (next.sampleRate > 0 && next.totalSamples > 0) {
            this.durationSeconds = next.totalSamples / next.sampleRate;
        }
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

    setDuration(seconds: number): void {
        this.durationSeconds = seconds;
        this.updateDefaultViewport();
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

    init(sampleRate: number, numChannels?: number): void {
        this.sampleRate = sampleRate;
        if (!this.hydratedPyramid) this.pyramid.init(sampleRate);
        this.sampleChannels = Array.from(
            { length: Math.max(1, numChannels ?? 1) },
            () => new Float32Array(0),
        );
        this.sampleCapacity = 0;
    }

    feed(chunk: AnalyzerChunk): void {
        const channels = chunk.channelData;
        const numChannels = channels.length;
        if (numChannels === 0) return;
        const sampleCount = channels[0].length;
        if (sampleCount === 0) return;
        this.appendSampleChannels(channels);
        if (!this.hydratedPyramid) {
            this.pyramid.appendSamples(channels);
            this.totalSamples += sampleCount;
        }
        this.decodedSamples += sampleCount;
        this.updateDefaultViewport();
        this.maybeRedraw();
    }

    finalize(): void {
        if (!this.hydratedPyramid) this.pyramid.finalize();
        else if (this.decodedSamples > 0) this.totalSamples = Math.max(this.totalSamples, this.decodedSamples);
        this.redraw();
    }

    private applySize(w: number, h: number, ratio: number): void {
        if (!this.canvas) return;
        this.cssWidth = w;
        this.cssHeight = h;
        this.dpr = ratio;
        this.canvas.width = Math.max(1, Math.round(w * ratio));
        this.canvas.height = Math.max(1, Math.round(h * ratio));
        this.ctx = this.canvas.getContext("2d");
        this.ctx?.scale(ratio, ratio);
    }

    private canDraw(): boolean {
        return (
            this.ctx !== null &&
            this.durationSeconds !== null &&
            this.pyramid.baseCount > 0 &&
            this.cssWidth > 0 &&
            this.cssHeight > 0
        );
    }

    private redraw(): void {
        if (!this.ctx) return;
        if (this.canDraw()) this.drawWaveform();
        else this.drawPlaceholder();
    }

    private maybeRedraw(): void {
        if (!this.ctx) return;
        const now = performance.now();
        if (now - this.lastRedrawAt >= REDRAW_INTERVAL_MS) {
            this.lastRedrawAt = now;
            if (this.canDraw()) this.drawWaveform();
        }
    }

    private drawPlaceholder(): void {
        const ctx = this.ctx;
        if (!ctx) return;
        ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
        ctx.strokeStyle = this.palette.placeholder;
        ctx.beginPath();
        ctx.moveTo(0, this.cssHeight / 2);
        ctx.lineTo(this.cssWidth, this.cssHeight / 2);
        ctx.stroke();
    }

    private drawWaveform(): void {
        const ctx = this.ctx;
        if (!ctx || this.durationSeconds === null) return;
        if (this.cssWidth <= 0 || this.cssHeight <= 0) return;
        const viewport = this.effectiveViewport();
        if (!viewport) return;
        const startSample = viewport.startSample;
        const availableSamples = Math.max(this.totalSamples, this.decodedSamples);
        const endSample = Math.min(viewport.endSample, availableSamples || viewport.totalSamples);
        if (endSample <= startSample) return;
        const span = endSample - startSample;
        const samplesPerPixel = span / Math.max(1, this.cssWidth);
        const cy = this.cssHeight / 2;
        const halfH = this.cssHeight / 2 - 1;

        ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);
        if (
            samplesPerPixel <= LINE_RENDER_SAMPLES_PER_PIXEL &&
            span <= MAX_SAMPLE_POINTS &&
            this.sampleChannels.length > 0
        ) {
            this.drawSampleLine(ctx, startSample, endSample, span, cy, halfH);
            return;
        }

        const bins = this.pyramid.envelopeBins({
            startSample,
            endSample,
            targetPoints: Math.max(1, Math.ceil(this.cssWidth)),
            samplesPerPixel,
            maximumSamplesPerBucket: Math.ceil(samplesPerPixel * 4),
        });
        const fallbackBins = bins.length > 0
            ? bins
            : this.pyramid.envelopeBins({
                  startSample,
                  endSample,
                  targetPoints: Math.max(1, Math.ceil(this.cssWidth)),
                  samplesPerPixel,
              });
        for (const bin of fallbackBins) {
            const x0 = ((bin.startSample - startSample) / span) * this.cssWidth;
            const x1 = ((bin.endSample - startSample) / span) * this.cssWidth;
            const yTop = cy - bin.maxValue * halfH;
            const yBot = cy - bin.minValue * halfH;
            const h = Math.max(1, yBot - yTop);
            ctx.fillStyle = this.fillStyleForRange(bin.startSample, bin.endSample);
            ctx.fillRect(Math.floor(x0), yTop, Math.max(1, Math.ceil(x1) - Math.floor(x0)), h);
        }
    }

    private drawSampleLine(
        ctx: OffscreenCanvasRenderingContext2D,
        startSample: number,
        endSample: number,
        span: number,
        cy: number,
        halfH: number,
    ): void {
        const channel = this.sampleChannels[0];
        if (!channel || channel.length === 0) return;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        const widthPx = Math.max(1, Math.ceil(this.cssWidth));
        const points: SampleLinePoint[] = [];
        for (let xi = 0; xi <= widthPx; xi++) {
            const samplePos = Math.max(
                startSample,
                Math.min(endSample - 1, startSample + (xi / widthPx) * span),
            );
            const v = cubicInterpolatedSample(channel, samplePos);
            const x = (xi / widthPx) * this.cssWidth;
            const y = cy - v * halfH;
            points.push({ x, y, sample: samplePos });
        }
        this.drawSectionedSamplePath(ctx, points);

        const sampleSpacing = this.cssWidth / Math.max(1, span);
        if (sampleSpacing < SAMPLE_DOT_MIN_SPACING_PX) return;
        for (let sample = startSample; sample < endSample; sample++) {
            const v = channel[sample] ?? 0;
            const x = ((sample - startSample) / span) * this.cssWidth;
            const y = cy - v * halfH;
            ctx.fillStyle = this.fillStyleForRange(sample, sample + 1);
            ctx.beginPath();
            ctx.arc(x, y, Math.max(1, 1.5 * this.dpr) / this.dpr, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    private drawSectionedSamplePath(
        ctx: OffscreenCanvasRenderingContext2D,
        points: SampleLinePoint[],
    ): void {
        ctx.lineWidth = SAMPLE_CURVE_LINE_WIDTH;
        if (this.colorMode !== "sections") {
            ctx.strokeStyle = this.sampleLineColor;
            drawSmoothedPath(ctx, points);
            return;
        }

        let segment: SampleLinePoint[] = [];
        let segmentColor = "";
        for (const point of points) {
            const color = this.fillStyleForRange(point.sample, point.sample + 1);
            if (segment.length > 0 && color !== segmentColor) {
                ctx.strokeStyle = segmentColor;
                drawSmoothedPath(ctx, segment);
                segment = [segment[segment.length - 1], point];
            } else {
                segment.push(point);
            }
            segmentColor = color;
        }
        if (segment.length > 0) {
            ctx.strokeStyle = segmentColor;
            drawSmoothedPath(ctx, segment);
        }
    }

    private fillStyleForRange(startSample: number, endSample: number): string {
        if (this.colorMode === "solid") {
            return this.sampleLineColor;
        }
        if (this.colorMode === "sections") {
            return this.sectionColorForRange(startSample, endSample) ?? this.sampleLineColor;
        }
        if (!this.bandEnergy || this.sampleRate <= 0) {
            return this.palette.fallback;
        }
        return bandEnergyToFillStyle(
            this.bandEnergy.queryRange(startSample / this.sampleRate, endSample / this.sampleRate),
            this.palette,
        );
    }

    private sectionColorForRange(startSample: number, endSample: number): string | null {
        if (this.sections.length === 0 || this.sampleRate <= 0) return null;
        const seconds = ((startSample + endSample) / 2) / this.sampleRate;
        const duration = this.effectiveDurationSeconds();
        for (const section of this.sections) {
            const range = resolveSectionRange(section, duration);
            if (!range) continue;
            if (seconds >= range.startSeconds && seconds < range.endSeconds) {
                return section.color;
            }
        }
        return null;
    }

    private effectiveDurationSeconds(): number | null {
        if (this.durationSeconds !== null && Number.isFinite(this.durationSeconds) && this.durationSeconds > 0) {
            return this.durationSeconds;
        }
        const total = Math.max(this.totalSamples, this.decodedSamples);
        return this.sampleRate > 0 && total > 0 ? total / this.sampleRate : null;
    }

    private appendSampleChannels(channels: Float32Array[]): void {
        if (this.sampleChannels.length !== channels.length) {
            this.sampleChannels = channels.map(() => new Float32Array(0));
            this.sampleCapacity = 0;
        }
        const sampleCount = channels[0]?.length ?? 0;
        const required = this.decodedSamples + sampleCount;
        if (required > this.sampleCapacity) {
            const nextCapacity = Math.max(required, this.sampleCapacity === 0 ? 4096 : this.sampleCapacity * 2);
            this.sampleChannels = channels.map((_, c) => {
                const next = new Float32Array(nextCapacity);
                const prev = this.sampleChannels[c];
                if (prev) next.set(prev.subarray(0, Math.min(prev.length, this.decodedSamples)));
                return next;
            });
            this.sampleCapacity = nextCapacity;
        }
        for (let c = 0; c < channels.length; c++) {
            this.sampleChannels[c].set(channels[c], this.decodedSamples);
        }
    }

    private effectiveViewport(): TimelineViewport | null {
        if (this.viewport) return this.viewport;
        const total = Math.max(this.totalSamples, this.decodedSamples);
        if (this.sampleRate <= 0 || total <= 0) return null;
        return {
            startSample: 0,
            endSample: total,
            sampleRate: this.sampleRate,
            totalSamples: total,
        };
    }

    private updateDefaultViewport(): void {
        if (this.viewport || this.sampleRate <= 0) return;
        const total = this.durationSeconds !== null
            ? Math.max(1, Math.round(this.durationSeconds * this.sampleRate))
            : Math.max(1, Math.max(this.totalSamples, this.decodedSamples));
        this.viewport = {
            startSample: 0,
            endSample: total,
            sampleRate: this.sampleRate,
            totalSamples: total,
        };
    }
}

function cubicInterpolatedSample(channel: Float32Array, samplePos: number): number {
    if (channel.length === 0) return 0;
    const i1 = Math.max(0, Math.min(channel.length - 1, Math.floor(samplePos)));
    const i0 = Math.max(0, i1 - 1);
    const i2 = Math.max(0, Math.min(channel.length - 1, i1 + 1));
    const i3 = Math.max(0, Math.min(channel.length - 1, i1 + 2));
    const t = samplePos - i1;
    const p0 = channel[i0] ?? 0;
    const p1 = channel[i1] ?? 0;
    const p2 = channel[i2] ?? 0;
    const p3 = channel[i3] ?? 0;
    const t2 = t * t;
    const t3 = t2 * t;
    return 0.5 * (
        2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3
    );
}

type SampleLinePoint = { x: number; y: number; sample: number };

function drawSmoothedPath(
    ctx: OffscreenCanvasRenderingContext2D,
    points: ReadonlyArray<{ x: number; y: number }>,
): void {
    if (points.length === 0) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    if (points.length === 1) {
        ctx.lineTo(points[0].x + 0.01, points[0].y);
        ctx.stroke();
        return;
    }
    for (let i = 1; i < points.length - 1; i++) {
        const current = points[i];
        const next = points[i + 1];
        ctx.quadraticCurveTo(
            current.x,
            current.y,
            (current.x + next.x) / 2,
            (current.y + next.y) / 2,
        );
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
}

function normalizeSections(sections: WaveformSectionRange[]): WaveformSectionRange[] {
    if (!Array.isArray(sections)) return [];
    return sections.flatMap((section): WaveformSectionRange[] => {
        if (!section || typeof section.color !== "string" || section.color.length === 0) {
            return [];
        }
        return [section];
    });
}

function resolveSectionRange(
    section: WaveformSectionRange,
    durationSeconds: number | null,
): { startSeconds: number; endSeconds: number } | null {
    const start = resolveSectionPoint(section.startSeconds, section.startNormalized, durationSeconds);
    const end = resolveSectionPoint(section.endSeconds, section.endNormalized, durationSeconds);
    if (start === null || end === null) return null;
    const startSeconds = Math.max(0, Math.min(start, end));
    const endSeconds = Math.max(0, Math.max(start, end));
    if (endSeconds <= startSeconds) return null;
    return { startSeconds, endSeconds };
}

function resolveSectionPoint(
    seconds: number | undefined,
    normalized: number | undefined,
    durationSeconds: number | null,
): number | null {
    if (typeof seconds === "number" && Number.isFinite(seconds)) return seconds;
    if (
        typeof normalized === "number" &&
        Number.isFinite(normalized) &&
        durationSeconds !== null &&
        Number.isFinite(durationSeconds) &&
        durationSeconds > 0
    ) {
        return Math.max(0, Math.min(1, normalized)) * durationSeconds;
    }
    return null;
}
