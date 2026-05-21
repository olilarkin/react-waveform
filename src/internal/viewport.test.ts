import { describe, expect, it } from "vitest";
import {
    clampViewport,
    fullViewport,
    isFullViewport,
    sampleToVisibleProgress,
    visibleProgressToSample,
    zoomViewportAtRatio,
} from "./viewport";

describe("timeline viewport", () => {
    it("creates and recognizes the full viewport", () => {
        const v = fullViewport(44100, 441000);
        expect(v).toEqual({
            startSample: 0,
            endSample: 441000,
            sampleRate: 44100,
            totalSamples: 441000,
        });
        expect(isFullViewport(v)).toBe(true);
    });

    it("zooms around the cursor anchor", () => {
        const v = fullViewport(100, 1000);
        const next = zoomViewportAtRatio(v, 0.25, 2);
        expect(next.endSample - next.startSample).toBe(500);
        expect(visibleProgressToSample(0.25, next)).toBe(250);
    });

    it("clamps to one sample at maximum zoom", () => {
        const v = clampViewport(10, 11, 100, 1000);
        const next = zoomViewportAtRatio(v, 0.5, 100);
        expect(next.endSample - next.startSample).toBe(1);
    });

    it("clamps viewport to the end of the file", () => {
        const v = clampViewport(900, 1200, 100, 1000);
        expect(v.startSample).toBe(700);
        expect(v.endSample).toBe(1000);
    });

    it("maps samples to visible progress", () => {
        const v = clampViewport(100, 300, 100, 1000);
        expect(sampleToVisibleProgress(200, v)).toBe(0.5);
        expect(visibleProgressToSample(0.5, v)).toBe(200);
    });
});
