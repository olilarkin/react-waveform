export type TimelineViewport = {
    startSample: number;
    endSample: number;
    sampleRate: number;
    totalSamples: number;
};

export const MIN_VIEWPORT_SAMPLES = 1;

export function fullViewport(
    sampleRate: number,
    totalSamples: number,
): TimelineViewport {
    const sr = sanitizeSampleRate(sampleRate);
    const total = sanitizeTotalSamples(totalSamples);
    return {
        startSample: 0,
        endSample: Math.max(MIN_VIEWPORT_SAMPLES, total),
        sampleRate: sr,
        totalSamples: total,
    };
}

export function viewportSpan(v: TimelineViewport): number {
    return Math.max(MIN_VIEWPORT_SAMPLES, v.endSample - v.startSample);
}

export function isFullViewport(v: TimelineViewport): boolean {
    return v.startSample <= 0 && v.endSample >= v.totalSamples;
}

export function clampViewport(
    startSample: number,
    endSample: number,
    sampleRate: number,
    totalSamples: number,
): TimelineViewport {
    const sr = sanitizeSampleRate(sampleRate);
    const total = sanitizeTotalSamples(totalSamples);
    const maxSpan = Math.max(MIN_VIEWPORT_SAMPLES, total);
    const rawSpan = Math.max(MIN_VIEWPORT_SAMPLES, endSample - startSample);
    const span = Math.min(maxSpan, rawSpan);
    const maxStart = Math.max(0, total - span);
    const start = Math.max(0, Math.min(maxStart, Math.round(startSample)));
    return {
        startSample: start,
        endSample: start + span,
        sampleRate: sr,
        totalSamples: total,
    };
}

export function zoomViewportAtRatio(
    viewport: TimelineViewport,
    anchorRatio: number,
    scale: number,
): TimelineViewport {
    const ratio = Math.max(0, Math.min(1, anchorRatio));
    const span = viewportSpan(viewport);
    const nextSpan = Math.max(
        MIN_VIEWPORT_SAMPLES,
        Math.min(viewport.totalSamples, Math.round(span / Math.max(0.001, scale))),
    );
    const anchorSample = viewport.startSample + span * ratio;
    const nextStart = anchorSample - nextSpan * ratio;
    return clampViewport(
        nextStart,
        nextStart + nextSpan,
        viewport.sampleRate,
        viewport.totalSamples,
    );
}

export function sampleToVisibleProgress(
    sample: number,
    viewport: TimelineViewport,
): number {
    const span = viewportSpan(viewport);
    return Math.max(
        0,
        Math.min(1, (sample - viewport.startSample) / span),
    );
}

export function visibleProgressToSample(
    progress: number,
    viewport: TimelineViewport,
): number {
    const p = Math.max(0, Math.min(1, progress));
    return Math.max(
        0,
        Math.min(
            viewport.totalSamples,
            Math.round(viewport.startSample + viewportSpan(viewport) * p),
        ),
    );
}

export function secondsToSample(seconds: number, sampleRate: number): number {
    return Math.max(0, Math.round(seconds * sanitizeSampleRate(sampleRate)));
}

export function sampleToSeconds(sample: number, sampleRate: number): number {
    return Math.max(0, sample) / sanitizeSampleRate(sampleRate);
}

function sanitizeSampleRate(sampleRate: number): number {
    return Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 1;
}

function sanitizeTotalSamples(totalSamples: number): number {
    return Math.max(MIN_VIEWPORT_SAMPLES, Math.round(totalSamples || 0));
}
