import { fullViewport, viewportSpan, type TimelineViewport } from "./viewport";

/**
 * Annotation lanes: rows of time spans drawn as a strip between the waveform
 * and the spectrogram, each row optionally labelled, coloured, and shaded by an
 * opacity envelope.
 *
 * `resolveLaneSpans` and `envelopeStops` are ports of the timeline annotation
 * layout in `@counterpoint-studio/audio-file-mcp-app`. The rendering is not a
 * port: upstream builds a static SVG keyed to the whole file, whereas here every
 * span is mapped through the timeline viewport so lanes track zoom and scroll,
 * and envelopes become per-span CSS gradients (an SVG `<linearGradient>` needs a
 * document-unique id, which does not survive multiple players on one page).
 */

export type AnnotationSpanInput = {
    startSeconds?: number;
    endSeconds?: number;
    startNormalized?: number;
    endNormalized?: number;
};

export type AnnotationEnvelopePointInput = {
    seconds?: number;
    normalized?: number;
    value: number;
};

export type AnnotationLaneInput = {
    id: string;
    label?: string;
    color?: string;
    visible?: boolean;
    spans: AnnotationSpanInput[];
    envelope?: AnnotationEnvelopePointInput[];
};

/** A span resolved to seconds, with `start <= end`. */
export type AnnotationSpan = { start: number; end: number };

/** An envelope point normalized over the whole file: offset and opacity in [0,1]. */
export type EnvelopeStop = { offset: number; opacity: number };

export type RenderedAnnotationSpan = {
    key: string;
    startProgress: number;
    endProgress: number;
    background: string;
};

export type RenderedAnnotationLane = {
    id: string;
    label?: string;
    spans: RenderedAnnotationSpan[];
};

const DEFAULT_FILL = "var(--wr-annotation-fill)";

// Sort by start; drop spans with a duplicate start (keep first); truncate each
// span's end down to the next span's start so rows never overlap. Also drops
// zero/negative-length spans after truncation.
export function resolveLaneSpans(spans: AnnotationSpan[]): AnnotationSpan[] {
    // Sort ascending by start. (Stable so duplicate-start dedup keeps the
    // first-encountered input order among equal starts.)
    const sorted = [...spans].sort((a, b) => a.start - b.start);

    // Drop spans whose start duplicates one already kept.
    const deduped: AnnotationSpan[] = [];
    let lastStart = Number.NaN;
    for (const span of sorted) {
        if (span.start === lastStart) continue;
        deduped.push(span);
        lastStart = span.start;
    }

    // Truncate each span's end down to the next span's start, then drop any
    // span whose resulting length is zero or negative.
    const result: AnnotationSpan[] = [];
    for (let i = 0; i < deduped.length; i++) {
        const span = deduped[i];
        const next = deduped[i + 1];
        const end = next ? Math.min(span.end, next.start) : span.end;
        if (end > span.start) {
            result.push({ start: span.start, end });
        }
    }
    return result;
}

// Envelope → sorted stops normalized to [0,1] offset over `duration`, opacity
// clamped to [0,1]. Times outside [0,duration] are clamped; empty/absent → [].
export function envelopeStops(
    envelope: { time: number; value: number }[] | undefined,
    duration: number,
): EnvelopeStop[] {
    if (!envelope || envelope.length === 0) return [];
    if (!Number.isFinite(duration) || duration <= 0) return [];
    return envelope
        .map((point) => ({
            offset: clamp01(point.time / duration),
            opacity: clamp01(point.value),
        }))
        .sort((a, b) => a.offset - b.offset);
}

/**
 * Maps lanes into viewport space. Lanes are kept even when they have no visible
 * spans so rows hold a stable vertical position while zooming; only
 * `visible: false` removes a lane (and with it, a row of band height).
 */
export function mapAnnotationLanes(
    lanes: AnnotationLaneInput[],
    duration: number,
    sampleRate: number,
    viewport: TimelineViewport | null,
    colorOverride?: string,
): RenderedAnnotationLane[] {
    if (!Array.isArray(lanes) || lanes.length === 0) return [];
    const activeViewport =
        viewport ??
        (Number.isFinite(duration) && duration > 0
            ? fullViewport(sampleRate, Math.max(1, Math.round(duration * sampleRate)))
            : null);
    if (!activeViewport) return [];

    // Unclamped so envelope stops keep their true position relative to a span
    // that has been clipped at a viewport edge.
    const toProgress = (seconds: number): number =>
        (seconds * activeViewport.sampleRate - activeViewport.startSample) /
        viewportSpan(activeViewport);

    return lanes.flatMap((lane): RenderedAnnotationLane[] => {
        if (lane.visible === false) return [];
        // Passed through unsanitized, like `markerLayer.color`: the value comes
        // from the host app's own props, not across a trust boundary as it does
        // upstream, and CSS vars are the idiom here.
        const fill = colorOverride ?? lane.color ?? DEFAULT_FILL;
        const stops = envelopeStops(resolveEnvelope(lane.envelope, duration), duration);
        const resolved = resolveLaneSpans(
            (Array.isArray(lane.spans) ? lane.spans : []).flatMap((span) => {
                const seconds = resolveSpanSeconds(span, duration);
                return seconds ? [seconds] : [];
            }),
        );

        const spans = resolved.flatMap((span): RenderedAnnotationSpan[] => {
            const startProgress = clamp01(toProgress(span.start));
            const endProgress = clamp01(toProgress(span.end));
            if (endProgress <= startProgress) return [];
            return [{
                key: `${span.start}:${span.end}`,
                startProgress,
                endProgress,
                background: spanBackground(
                    fill,
                    stops,
                    startProgress,
                    endProgress,
                    duration,
                    toProgress,
                ),
            }];
        });

        return [{ id: lane.id, label: lane.label, spans }];
    });
}

/**
 * Background for one span: the flat fill when the lane has no envelope, else a
 * left-to-right gradient whose stops are re-expressed in the span element's own
 * coordinates (0% = span start, 100% = span end).
 */
export function spanBackground(
    fill: string,
    stops: EnvelopeStop[],
    startProgress: number,
    endProgress: number,
    duration: number,
    toProgress: (seconds: number) => number,
): string {
    if (stops.length === 0) return fill;
    const width = endProgress - startProgress;
    if (width <= 0) return fill;

    // Offsets are left unclamped here: a stop outside the span still positions
    // the ones inside it correctly, and clipping below needs the true positions
    // to interpolate against.
    const local = stops.map((stop) => ({
        offset: (toProgress(stop.offset * duration) - startProgress) / width,
        opacity: stop.opacity,
    }));

    // A gradient needs two stops; a single envelope point shades the span flatly.
    if (local.length === 1) {
        const color = withOpacity(fill, local[0].opacity);
        return `linear-gradient(to right, ${color} 0%, ${color} 100%)`;
    }

    const parts = clipStopsToSpan(local).map(
        (stop) => `${withOpacity(fill, stop.opacity)} ${formatPercent(stop.offset)}`,
    );
    return `linear-gradient(to right, ${parts.join(", ")})`;
}

/**
 * Trims stops to the span's own 0..1 range, replacing those that fall outside it
 * with edge stops carrying the opacity the envelope actually has at the edge.
 *
 * Clamping an outside stop's offset instead would carry its opacity inwards: a
 * 0→1 envelope on a span clipped at its midpoint by the viewport would start the
 * visible part at 0 rather than the correct 0.5. Dropping the outside stops also
 * keeps the emitted gradient short when a dense envelope is zoomed into.
 */
function clipStopsToSpan(stops: EnvelopeStop[]): EnvelopeStop[] {
    return [
        { offset: 0, opacity: opacityAt(stops, 0) },
        ...stops.filter((stop) => stop.offset > 0 && stop.offset < 1),
        { offset: 1, opacity: opacityAt(stops, 1) },
    ];
}

/** Opacity of a sorted stop list at `offset`, holding the end values outside it. */
function opacityAt(stops: EnvelopeStop[], offset: number): number {
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (offset <= first.offset) return first.opacity;
    if (offset >= last.offset) return last.opacity;
    for (let i = 1; i < stops.length; i++) {
        const previous = stops[i - 1];
        const next = stops[i];
        if (offset > next.offset) continue;
        const span = next.offset - previous.offset;
        if (span <= 0) return next.opacity;
        const ratio = (offset - previous.offset) / span;
        return previous.opacity + (next.opacity - previous.opacity) * ratio;
    }
    return last.opacity;
}

function resolveEnvelope(
    envelope: AnnotationEnvelopePointInput[] | undefined,
    duration: number,
): { time: number; value: number }[] | undefined {
    if (!Array.isArray(envelope) || envelope.length === 0) return undefined;
    const points = envelope.flatMap((point) => {
        const time = resolvePointSeconds(point.seconds, point.normalized, duration);
        if (time === null || typeof point.value !== "number" || !Number.isFinite(point.value)) {
            return [];
        }
        return [{ time, value: point.value }];
    });
    return points.length > 0 ? points : undefined;
}

function resolveSpanSeconds(
    span: AnnotationSpanInput,
    duration: number,
): AnnotationSpan | null {
    const start = resolvePointSeconds(span.startSeconds, span.startNormalized, duration);
    const end = resolvePointSeconds(span.endSeconds, span.endNormalized, duration);
    if (start === null || end === null) return null;
    const lo = Math.max(0, Math.min(start, end));
    const hi = Math.max(0, Math.max(start, end));
    return { start: lo, end: hi };
}

function resolvePointSeconds(
    seconds: number | undefined,
    normalized: number | undefined,
    duration: number,
): number | null {
    if (typeof seconds === "number" && Number.isFinite(seconds)) return seconds;
    if (
        typeof normalized === "number" &&
        Number.isFinite(normalized) &&
        Number.isFinite(duration) &&
        duration > 0
    ) {
        return normalized * duration;
    }
    return null;
}

function withOpacity(fill: string, opacity: number): string {
    if (opacity >= 1) return fill;
    return `color-mix(in srgb, ${fill} ${formatPercent(opacity)}, transparent)`;
}

// Trimmed so gradient strings stay stable and readable rather than carrying
// full float noise from the viewport division.
function formatPercent(value: number): string {
    return `${Number((clamp01(value) * 100).toFixed(4))}%`;
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value));
}
