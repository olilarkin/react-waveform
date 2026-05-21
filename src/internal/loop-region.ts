import { formatTime } from "./time-display";
import type { WebAudioPlayer } from "./web-audio-player";
import {
    fullViewport,
    sampleToVisibleProgress,
    secondsToSample,
    type TimelineViewport,
} from "./viewport";

export type LoopRegion = {
    setPreview(p1: number, p2: number): void;
    setPreviewSeconds(startSec: number, endSec: number): void;
    setRegion(startSec: number, endSec: number, notify?: boolean): void;
    getRegion(): { startSeconds: number; endSeconds: number } | null;
    setViewport(viewport: TimelineViewport | null): void;
    clearRegion(notify?: boolean): void;
    destroy(): void;
};

// Neutral name so the observer reads as "region selection" rather than
// "loop region" — the model-context layer never frames the selection as a
// loop, even though this module name reflects its original use.
export type RegionObserver = {
    onPreview?(startSec: number, endSec: number): void;
    onCommit?(startSec: number, endSec: number): void;
    onCleared?(): void;
};

export function normalizeRegion(p1: number, p2: number): { start: number; end: number } {
    const a = Math.max(0, Math.min(1, p1));
    const b = Math.max(0, Math.min(1, p2));
    return a <= b ? { start: a, end: b } : { start: b, end: a };
}

export function createLoopRegion(
    audio: WebAudioPlayer,
    _seekBarEl: HTMLElement,
    regionEl: HTMLElement,
    statsEl: HTMLElement,
    startEl: HTMLElement,
    endEl: HTMLElement,
    observer?: RegionObserver,
): LoopRegion {
    let hasRegion = false;
    let regionStartSec = 0;
    let regionEndSec = 0;
    let viewport: TimelineViewport | null = null;

    const setVars = (start: number, end: number) => {
        regionEl.style.setProperty("--loop-start", String(start));
        regionEl.style.setProperty("--loop-end", String(end));
    };

    const visibleProgressForSeconds = (seconds: number): number => {
        const { duration } = audio;
        if (!Number.isFinite(duration) || duration <= 0) return 0;
        const activeViewport =
            viewport ??
            fullViewport(1, Math.max(1, Math.round(duration)));
        const sample = secondsToSample(seconds, activeViewport.sampleRate);
        return sampleToVisibleProgress(sample, activeViewport);
    };

    const updateRegionDisplay = () => {
        if (!hasRegion) return;
        const start = visibleProgressForSeconds(regionStartSec);
        const end = visibleProgressForSeconds(regionEndSec);
        setVars(start, end);
        regionEl.hidden = end <= 0 || start >= 1;
    };

    regionEl.hidden = true;
    statsEl.hidden = true;
    setVars(0, 0);

    return {
        setPreview(p1, p2) {
            const { start, end } = normalizeRegion(p1, p2);
            const { duration } = audio;
            this.setPreviewSeconds(start * duration, end * duration);
        },
        setPreviewSeconds(startSec, endSec) {
            const start = visibleProgressForSeconds(startSec);
            const end = visibleProgressForSeconds(endSec);
            setVars(start, end);
            regionEl.hidden = false;
            const { duration } = audio;
            if (Number.isFinite(duration) && duration > 0) {
                startEl.textContent = formatTime(startSec);
                endEl.textContent = formatTime(endSec);
                statsEl.hidden = false;
                observer?.onPreview?.(startSec, endSec);
            }
        },
        setRegion(startSec, endSec, notify = true) {
            const { duration } = audio;
            if (!Number.isFinite(duration) || duration <= 0) {
                this.clearRegion(notify);
                return;
            }
            const startClamped = Math.max(0, Math.min(duration, startSec));
            const endClamped = Math.max(0, Math.min(duration, endSec));
            const start = Math.min(startClamped, endClamped);
            const end = Math.max(startClamped, endClamped);
            hasRegion = true;
            regionStartSec = start;
            regionEndSec = end;
            audio.setLoopRegion(start, end);
            updateRegionDisplay();
            startEl.textContent = formatTime(start);
            endEl.textContent = formatTime(end);
            statsEl.hidden = false;
            if (notify) observer?.onCommit?.(start, end);
        },
        getRegion() {
            return hasRegion
                ? { startSeconds: regionStartSec, endSeconds: regionEndSec }
                : null;
        },
        setViewport(nextViewport) {
            viewport = nextViewport;
            updateRegionDisplay();
        },
        clearRegion(notify = true) {
            hasRegion = false;
            regionStartSec = 0;
            regionEndSec = 0;
            audio.clearLoopRegion();
            regionEl.hidden = true;
            statsEl.hidden = true;
            startEl.textContent = "00:00.000";
            endEl.textContent = "00:00.000";
            setVars(0, 0);
            if (notify) observer?.onCleared?.();
        },
        destroy() {
            // No persistent listeners: the facade owns loop-region playback.
        },
    };
}
