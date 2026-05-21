import { type LoopRegion, normalizeRegion } from "./loop-region";
import type { WebAudioPlayer } from "./web-audio-player";
import {
    clampViewport,
    fullViewport,
    isFullViewport,
    sampleToSeconds,
    sampleToVisibleProgress,
    secondsToSample,
    visibleProgressToSample,
    viewportSpan,
    zoomViewportAtRatio,
    type TimelineViewport,
} from "./viewport";

export type SeekBar = {
    setSampleRate(sampleRate: number): void;
    setViewport(viewport: TimelineViewport): void;
    setSnapMarkers(markersSeconds: number[]): void;
    zoomAtProgress(progress: number, scale: number): void;
    zoomAtPlayhead(scale: number): void;
    resetViewport(): void;
    destroy(): void;
};

export type ViewportInteraction = "live" | "settled";

export type PlayheadFollowOptions = {
    enabled?: boolean;
    edgeFraction?: number;
    resumeDelayMs?: number;
};

export type MarkerSnapOptions = {
    enabled?: boolean;
    radiusPx?: number;
};

const LOOP_DRAG_PX = 4;
const RANGE_HANDLE_HIT_PX = 8;
const DEFAULT_MARKER_SNAP_RADIUS_PX = 12;
const FULL_VIEW_SNAP_FRACTION = 0.98;
const DEFAULT_FOLLOW_EDGE_FRACTION = 0.18;
const DEFAULT_FOLLOW_RESUME_DELAY_MS = 250;

export function gestureKind(
    downX: number,
    currentX: number,
    threshold: number,
): "click" | "drag" {
    return Math.abs(currentX - downX) >= threshold ? "drag" : "click";
}

export function followViewportForSample(
    viewport: TimelineViewport,
    sample: number,
    edgeFraction: number = DEFAULT_FOLLOW_EDGE_FRACTION,
): TimelineViewport {
    if (isFullViewport(viewport)) return viewport;
    const span = viewportSpan(viewport);
    const edge = sanitizeFollowEdgeFraction(edgeFraction);
    const lowerMargin = viewport.startSample + span * edge;
    const upperMargin = viewport.endSample - span * edge;
    if (sample >= lowerMargin && sample <= upperMargin) return viewport;
    const nextStart =
        sample < lowerMargin
            ? sample - span * edge
            : sample - span * (1 - edge);
    return clampViewport(
        nextStart,
        nextStart + span,
        viewport.sampleRate,
        viewport.totalSamples,
    );
}

export type RangeEditHit = "start" | "end" | "move" | "create";

export function rangeEditHitTest(
    pointerProgress: number,
    startProgress: number,
    endProgress: number,
    widthPx: number,
    handleHitPx: number = RANGE_HANDLE_HIT_PX,
): RangeEditHit {
    const p = Math.max(0, Math.min(1, pointerProgress));
    const start = Math.max(0, Math.min(1, Math.min(startProgress, endProgress)));
    const end = Math.max(0, Math.min(1, Math.max(startProgress, endProgress)));
    const hitFraction = widthPx > 0 ? handleHitPx / widthPx : 0;
    if (Math.abs(p - start) <= hitFraction) return "start";
    if (Math.abs(p - end) <= hitFraction) return "end";
    if (p > start && p < end) return "move";
    return "create";
}

export function snapSecondsToMarker(
    seconds: number,
    viewport: TimelineViewport,
    markersSeconds: readonly number[],
    widthPx: number,
    radiusPx: number = DEFAULT_MARKER_SNAP_RADIUS_PX,
): number {
    if (markersSeconds.length === 0 || widthPx <= 0) return seconds;
    const targetSample = seconds * viewport.sampleRate;
    const radiusSamples = (viewportSpan(viewport) / widthPx) * Math.max(0, radiusPx);
    let bestSeconds = seconds;
    let bestDistance = radiusSamples + 1;
    for (const markerSeconds of markersSeconds) {
        if (!Number.isFinite(markerSeconds)) continue;
        const markerSample = markerSeconds * viewport.sampleRate;
        if (markerSample < viewport.startSample || markerSample > viewport.endSample) {
            continue;
        }
        const distance = Math.abs(markerSample - targetSample);
        if (distance <= radiusSamples && distance < bestDistance) {
            bestSeconds = markerSeconds;
            bestDistance = distance;
        }
    }
    return bestSeconds;
}

export function createSeekBar(
    audio: WebAudioPlayer,
    seekBarEl: HTMLElement,
    loopRegion: LoopRegion,
    onProgress?: (progress: number) => void,
    options: {
        rangeSelection?: boolean;
        loopSelection?: boolean;
        followPlayback?: boolean | PlayheadFollowOptions;
        snapToMarkers?: boolean | MarkerSnapOptions;
        snapMarkers?: number[];
    } = {},
    onViewportChange?: (
        viewport: TimelineViewport,
        interaction: ViewportInteraction,
    ) => void,
): SeekBar {
    const rangeSelection = options.rangeSelection ?? options.loopSelection ?? false;
    const followPlayback = normalizePlayheadFollowOptions(options.followPlayback);
    let followSuppressedUntilMs = 0;
    const markerSnap = normalizeMarkerSnapOptions(options.snapToMarkers);
    let snapMarkers = sanitizeSnapMarkers(options.snapMarkers);
    let rafId = 0;
    let gestureState: "idle" | "pressed" | "dragging" = "idle";
    let rangeEditMode: RangeEditHit = "create";
    let downX = 0;
    let downProgress = 0;
    let downSeconds = 0;
    let downRegionStart = 0;
    let downRegionEnd = 0;
    let downRegionGrabOffset = 0;
    let wasPlayingBeforeScrub = false;
    let sampleRate = 1;
    let viewport: TimelineViewport | null = null;
    let pendingViewportRaf = 0;
    let pendingViewport: TimelineViewport | null = null;
    let pendingSettledTimer = 0;

    const setProgress = (p: number) => {
        seekBarEl.style.setProperty("--progress", String(p));
        onProgress?.(p);
    };

    const postViewport = (
        next: TimelineViewport,
        interaction: ViewportInteraction,
    ) => {
        onViewportChange?.(next, interaction);
    };

    const scheduleSettledViewport = (next: TimelineViewport) => {
        if (pendingSettledTimer !== 0) {
            clearTimeout(pendingSettledTimer);
        }
        pendingSettledTimer = window.setTimeout(() => {
            pendingSettledTimer = 0;
            postViewport(next, "settled");
        }, 160);
    };

    const publishViewport = (
        next: TimelineViewport,
        interaction: ViewportInteraction = "settled",
    ) => {
        if (
            viewport &&
            viewport.startSample === next.startSample &&
            viewport.endSample === next.endSample &&
            viewport.sampleRate === next.sampleRate &&
            viewport.totalSamples === next.totalSamples
        ) {
            return;
        }
        viewport = next;
        loopRegion.setViewport(next);
        setProgress(secondsToVisibleProgress(audio.currentTime));
        seekBarEl.dataset.zoomed = isFullViewport(next) ? "false" : "true";
        pendingViewport = next;
        if (pendingViewportRaf !== 0) return;
        pendingViewportRaf = requestAnimationFrame(() => {
            pendingViewportRaf = 0;
            const v = pendingViewport;
            pendingViewport = null;
            if (v) {
                postViewport(v, interaction);
                if (interaction === "live") scheduleSettledViewport(v);
            }
        });
    };

    const ensureViewport = (): TimelineViewport | null => {
        const { duration } = audio;
        if (!Number.isFinite(duration) || duration <= 0) return null;
        const totalSamples = Math.max(1, Math.round(duration * sampleRate));
        if (!viewport || viewport.totalSamples !== totalSamples || viewport.sampleRate !== sampleRate) {
            const next = fullViewport(sampleRate, totalSamples);
            viewport = next;
            loopRegion.setViewport(next);
            postViewport(next, "settled");
        }
        return viewport;
    };

    const secondsToVisibleProgress = (seconds: number): number => {
        const active = ensureViewport();
        if (!active) return 0;
        return sampleToVisibleProgress(secondsToSample(seconds, active.sampleRate), active);
    };

    const visibleProgressToSeconds = (progress: number): number => {
        const active = ensureViewport();
        if (!active) return 0;
        return sampleToSeconds(visibleProgressToSample(progress, active), active.sampleRate);
    };

    const visibleProgressToGestureSeconds = (
        progress: number,
        snapToMarkers: boolean,
    ): number => {
        const seconds = visibleProgressToSeconds(progress);
        if (!snapToMarkers || !markerSnap.enabled) return seconds;
        const active = ensureViewport();
        if (!active) return seconds;
        const rect = seekBarEl.getBoundingClientRect();
        return snapSecondsToMarker(
            seconds,
            active,
            snapMarkers,
            rect.width,
            markerSnap.radiusPx,
        );
    };

    const suppressFollowPlayback = () => {
        if (!followPlayback.enabled) return;
        followSuppressedUntilMs = Date.now() + followPlayback.resumeDelayMs;
    };

    const tick = () => {
        if (gestureState === "idle") {
            const { currentTime, duration } = audio;
            if (Number.isFinite(duration) && duration > 0) {
                if (followPlayback.enabled && Date.now() >= followSuppressedUntilMs) {
                    const active = ensureViewport();
                    if (active) {
                        const sample = currentTime * active.sampleRate;
                        publishViewport(
                            followViewportForSample(active, sample, followPlayback.edgeFraction),
                            "live",
                        );
                    }
                }
                setProgress(secondsToVisibleProgress(currentTime));
            }
        }
        rafId = requestAnimationFrame(tick);
    };

    const startRaf = () => {
        if (rafId === 0) {
            rafId = requestAnimationFrame(tick);
        }
    };

    const stopRaf = () => {
        if (rafId !== 0) {
            cancelAnimationFrame(rafId);
            rafId = 0;
        }
    };

    const onPlay = () => startRaf();
    const onPause = () => stopRaf();

    const onSeeked = () => {
        if (gestureState !== "idle") return;
        const { currentTime, duration } = audio;
        if (Number.isFinite(duration) && duration > 0) {
            setProgress(secondsToVisibleProgress(currentTime));
        }
    };

    const pointerToProgress = (e: PointerEvent): number => {
        const rect = seekBarEl.getBoundingClientRect();
        if (rect.width <= 0) return 0;
        const x = e.clientX - rect.left;
        return Math.max(0, Math.min(1, x / rect.width));
    };

    const currentRangeEditHit = (progress: number): RangeEditHit => {
        const region = loopRegion.getRegion();
        const rect = seekBarEl.getBoundingClientRect();
        if (!region || rect.width <= 0) return "create";
        return rangeEditHitTest(
            progress,
            secondsToVisibleProgress(region.startSeconds),
            secondsToVisibleProgress(region.endSeconds),
            rect.width,
        );
    };

    const isPlayPauseTarget = (target: EventTarget | null): boolean => {
        if (!(target instanceof Element)) return false;
        return target.closest("#play-pause") !== null;
    };

    const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0) return;
        if (isPlayPauseTarget(e.target)) return;
        const { duration } = audio;
        if (!Number.isFinite(duration) || duration <= 0) return;
        seekBarEl.setPointerCapture(e.pointerId);
        gestureState = "pressed";
        downX = e.clientX;
        downProgress = pointerToProgress(e);
        const existingRegion = loopRegion.getRegion();
        rangeEditMode = rangeSelection ? currentRangeEditHit(downProgress) : "create";
        downSeconds = visibleProgressToGestureSeconds(
            downProgress,
            rangeEditMode !== "move",
        );
        if (existingRegion && rangeEditMode !== "create") {
            downRegionStart = existingRegion.startSeconds;
            downRegionEnd = existingRegion.endSeconds;
            downRegionGrabOffset = downSeconds - downRegionStart;
        } else {
            downRegionStart = downSeconds;
            downRegionEnd = downSeconds;
            downRegionGrabOffset = 0;
        }
        wasPlayingBeforeScrub = !audio.paused;
        if (wasPlayingBeforeScrub) audio.pause();
        suppressFollowPlayback();
        if (rangeEditMode === "create") {
            audio.currentTime = downSeconds;
            setProgress(downProgress);
            if (rangeSelection) loopRegion.clearRegion();
        }
    };

    const onPointerMove = (e: PointerEvent) => {
        if (gestureState === "idle") return;
        const kind = gestureKind(downX, e.clientX, LOOP_DRAG_PX);
        if (gestureState === "pressed" && kind === "drag") {
            gestureState = "dragging";
        }
        if (gestureState === "dragging") {
            if (rangeSelection) {
                previewRangeEdit(
                    visibleProgressToGestureSeconds(
                        pointerToProgress(e),
                        rangeEditMode !== "move",
                    ),
                );
            }
        }
    };

    const previewRangeEdit = (seconds: number) => {
        const { duration } = audio;
        if (!Number.isFinite(duration) || duration <= 0) return;
        if (rangeEditMode === "start") {
            loopRegion.setPreviewSeconds(seconds, downRegionEnd);
            return;
        }
        if (rangeEditMode === "end") {
            loopRegion.setPreviewSeconds(downRegionStart, seconds);
            return;
        }
        if (rangeEditMode === "move") {
            const span = Math.max(0, downRegionEnd - downRegionStart);
            const start = Math.max(0, Math.min(duration - span, seconds - downRegionGrabOffset));
            loopRegion.setPreviewSeconds(start, start + span);
            return;
        }
        loopRegion.setPreviewSeconds(downSeconds, seconds);
    };

    const commitRangeEdit = (seconds: number): number => {
        const { duration } = audio;
        if (!Number.isFinite(duration) || duration <= 0) return 0;
        if (rangeEditMode === "start") {
            loopRegion.setRegion(seconds, downRegionEnd);
            return Math.min(seconds, downRegionEnd);
        }
        if (rangeEditMode === "end") {
            loopRegion.setRegion(downRegionStart, seconds);
            return Math.min(downRegionStart, seconds);
        }
        if (rangeEditMode === "move") {
            const span = Math.max(0, downRegionEnd - downRegionStart);
            const start = Math.max(0, Math.min(duration - span, seconds - downRegionGrabOffset));
            loopRegion.setRegion(start, start + span);
            return start;
        }
        const p1 = downSeconds / duration;
        const p2 = seconds / duration;
        const { start, end } = normalizeRegion(p1, p2);
        loopRegion.setRegion(start * duration, end * duration);
        return start * duration;
    };

    const onPointerUpOrCancel = (e: PointerEvent) => {
        if (gestureState === "idle") return;
        if (seekBarEl.hasPointerCapture(e.pointerId)) {
            seekBarEl.releasePointerCapture(e.pointerId);
        }
        const wasDragging = gestureState === "dragging";
        gestureState = "idle";
        wasPlayingBeforeScrub = false;
        suppressFollowPlayback();
        if (e.type === "pointercancel") {
            if (wasDragging && rangeSelection) {
                if (rangeEditMode === "create") {
                    loopRegion.clearRegion();
                } else {
                    loopRegion.setRegion(downRegionStart, downRegionEnd);
                }
            }
            return;
        }
        const { duration } = audio;
        if (!Number.isFinite(duration) || duration <= 0) return;
        if (wasDragging) {
            if (rangeSelection) {
                const startSeconds = commitRangeEdit(
                    visibleProgressToGestureSeconds(
                        pointerToProgress(e),
                        rangeEditMode !== "move",
                    ),
                );
                if (rangeEditMode === "create") {
                    audio.currentTime = startSeconds;
                    setProgress(secondsToVisibleProgress(startSeconds));
                }
            }
        } else if (rangeEditMode !== "create") {
            audio.currentTime = downSeconds;
            setProgress(downProgress);
        }
        if (wasPlayingBeforeScrub) void audio.play();
    };

    const onWheel = (e: WheelEvent) => {
        const active = ensureViewport();
        if (!active) return;
        e.preventDefault();
        const rect = seekBarEl.getBoundingClientRect();
        if (rect.width <= 0) return;
        const anchor = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const delta = e.deltaY;
        const scale = Math.exp(-delta * 0.0025);
        suppressFollowPlayback();
        applyZoomAtProgress(anchor, scale, "live");
    };

    const applyZoomAtProgress = (
        progress: number,
        scale: number,
        interaction: ViewportInteraction = "settled",
    ) => {
        const active = ensureViewport();
        if (!active) return;
        let next = zoomViewportAtRatio(active, progress, scale);
        const nextSpan = next.endSample - next.startSample;
        if (nextSpan >= next.totalSamples * FULL_VIEW_SNAP_FRACTION) {
            next = fullViewport(next.sampleRate, next.totalSamples);
        }
        publishViewport(next, interaction);
    };

    const zoomAtPlayhead = (scale: number) => {
        applyZoomAtProgress(secondsToVisibleProgress(audio.currentTime), scale, "settled");
    };

    const resetViewport = () => {
        const active = ensureViewport();
        if (!active) return;
        publishViewport(fullViewport(active.sampleRate, active.totalSamples), "settled");
    };

    const onDoubleClick = (e: MouseEvent) => {
        if (isPlayPauseTarget(e.target)) return;
        resetViewport();
    };

    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("seeked", onSeeked);
    seekBarEl.addEventListener("pointerdown", onPointerDown);
    seekBarEl.addEventListener("pointermove", onPointerMove);
    seekBarEl.addEventListener("pointerup", onPointerUpOrCancel);
    seekBarEl.addEventListener("pointercancel", onPointerUpOrCancel);
    seekBarEl.addEventListener("wheel", onWheel, { passive: false });
    seekBarEl.addEventListener("dblclick", onDoubleClick);

    setProgress(0);

    return {
        setSampleRate(nextSampleRate) {
            if (Number.isFinite(nextSampleRate) && nextSampleRate > 0) {
                sampleRate = nextSampleRate;
                viewport = null;
                ensureViewport();
            }
        },
        setViewport(nextViewport) {
            publishViewport(nextViewport, "settled");
        },
        setSnapMarkers(markersSeconds) {
            snapMarkers = sanitizeSnapMarkers(markersSeconds);
        },
        zoomAtProgress(progress, scale) {
            applyZoomAtProgress(progress, scale);
        },
        zoomAtPlayhead,
        resetViewport,
        destroy() {
            stopRaf();
            if (pendingViewportRaf !== 0) {
                cancelAnimationFrame(pendingViewportRaf);
                pendingViewportRaf = 0;
            }
            if (pendingSettledTimer !== 0) {
                clearTimeout(pendingSettledTimer);
                pendingSettledTimer = 0;
            }
            pendingViewport = null;
            gestureState = "idle";
            wasPlayingBeforeScrub = false;
            audio.removeEventListener("play", onPlay);
            audio.removeEventListener("pause", onPause);
            audio.removeEventListener("seeked", onSeeked);
            seekBarEl.removeEventListener("pointerdown", onPointerDown);
            seekBarEl.removeEventListener("pointermove", onPointerMove);
            seekBarEl.removeEventListener("pointerup", onPointerUpOrCancel);
            seekBarEl.removeEventListener("pointercancel", onPointerUpOrCancel);
            seekBarEl.removeEventListener("wheel", onWheel);
            seekBarEl.removeEventListener("dblclick", onDoubleClick);
            setProgress(0);
        },
    };
}

function normalizePlayheadFollowOptions(
    options: boolean | PlayheadFollowOptions | undefined,
): Required<PlayheadFollowOptions> {
    if (options === true) {
        return {
            enabled: true,
            edgeFraction: DEFAULT_FOLLOW_EDGE_FRACTION,
            resumeDelayMs: DEFAULT_FOLLOW_RESUME_DELAY_MS,
        };
    }
    if (typeof options === "object" && options !== null) {
        return {
            enabled: options.enabled !== false,
            edgeFraction: sanitizeFollowEdgeFraction(options.edgeFraction),
            resumeDelayMs: sanitizeFollowResumeDelayMs(options.resumeDelayMs),
        };
    }
    return {
        enabled: false,
        edgeFraction: DEFAULT_FOLLOW_EDGE_FRACTION,
        resumeDelayMs: DEFAULT_FOLLOW_RESUME_DELAY_MS,
    };
}

function normalizeMarkerSnapOptions(
    options: boolean | MarkerSnapOptions | undefined,
): Required<MarkerSnapOptions> {
    if (options === true) {
        return { enabled: true, radiusPx: DEFAULT_MARKER_SNAP_RADIUS_PX };
    }
    if (typeof options === "object" && options !== null) {
        return {
            enabled: options.enabled !== false,
            radiusPx: sanitizeMarkerSnapRadius(options.radiusPx),
        };
    }
    return { enabled: false, radiusPx: DEFAULT_MARKER_SNAP_RADIUS_PX };
}

function sanitizeMarkerSnapRadius(radiusPx: number | undefined): number {
    if (typeof radiusPx !== "number" || !Number.isFinite(radiusPx)) {
        return DEFAULT_MARKER_SNAP_RADIUS_PX;
    }
    return Math.max(1, Math.min(64, radiusPx));
}

function sanitizeSnapMarkers(markersSeconds: readonly number[] | undefined): number[] {
    if (!Array.isArray(markersSeconds)) return [];
    return markersSeconds
        .filter((seconds) => Number.isFinite(seconds) && seconds >= 0)
        .slice()
        .sort((a, b) => a - b);
}

function sanitizeFollowEdgeFraction(edgeFraction: number | undefined): number {
    if (typeof edgeFraction !== "number" || !Number.isFinite(edgeFraction)) {
        return DEFAULT_FOLLOW_EDGE_FRACTION;
    }
    return Math.max(0.05, Math.min(0.45, edgeFraction));
}

function sanitizeFollowResumeDelayMs(resumeDelayMs: number | undefined): number {
    if (typeof resumeDelayMs !== "number" || !Number.isFinite(resumeDelayMs)) {
        return DEFAULT_FOLLOW_RESUME_DELAY_MS;
    }
    return Math.max(0, Math.min(5000, resumeDelayMs));
}
