import { describe, it, expect, vi } from "vitest";
import {
    createSeekBar,
    followViewportForSample,
    gestureKind,
    rangeEditHitTest,
    snapSecondsToMarker,
} from "./seek-bar";
import type { LoopRegion } from "./loop-region";
import type { WebAudioPlayer } from "./web-audio-player";

describe("gestureKind", () => {
    it("returns click when movement is below threshold", () => {
        expect(gestureKind(100, 102, 4)).toBe("click");
        expect(gestureKind(100, 100, 4)).toBe("click");
        expect(gestureKind(100, 97, 4)).toBe("click");
    });
    it("returns drag at or above threshold", () => {
        expect(gestureKind(100, 104, 4)).toBe("drag");
        expect(gestureKind(100, 96, 4)).toBe("drag");
        expect(gestureKind(100, 200, 4)).toBe("drag");
    });
});

describe("followViewportForSample", () => {
    it("keeps the viewport stable while the playhead stays inside the margins", () => {
        const viewport = {
            startSample: 100,
            endSample: 500,
            sampleRate: 100,
            totalSamples: 1000,
        };

        expect(followViewportForSample(viewport, 250)).toBe(viewport);
    });

    it("shifts a zoomed viewport when the playhead exits the edge margin", () => {
        const viewport = {
            startSample: 100,
            endSample: 500,
            sampleRate: 100,
            totalSamples: 1000,
        };

        expect(followViewportForSample(viewport, 470, 0.2)).toMatchObject({
            startSample: 150,
            endSample: 550,
        });
        expect(followViewportForSample(viewport, 120, 0.2)).toMatchObject({
            startSample: 40,
            endSample: 440,
        });
    });

    it("does not shift the full-file viewport", () => {
        const viewport = {
            startSample: 0,
            endSample: 1000,
            sampleRate: 100,
            totalSamples: 1000,
        };

        expect(followViewportForSample(viewport, 990)).toBe(viewport);
    });
});

describe("rangeEditHitTest", () => {
    it("detects range handles, interior moves, and new selections", () => {
        expect(rangeEditHitTest(0.205, 0.2, 0.6, 400)).toBe("start");
        expect(rangeEditHitTest(0.595, 0.2, 0.6, 400)).toBe("end");
        expect(rangeEditHitTest(0.4, 0.2, 0.6, 400)).toBe("move");
        expect(rangeEditHitTest(0.8, 0.2, 0.6, 400)).toBe("create");
    });
});

describe("snapSecondsToMarker", () => {
    it("snaps to a marker inside the zoom-relative radius", () => {
        const viewport = {
            startSample: 0,
            endSample: 1000,
            sampleRate: 100,
            totalSamples: 1000,
        };

        expect(snapSecondsToMarker(4.95, viewport, [5], 100, 12)).toBe(5);
        expect(snapSecondsToMarker(4.5, viewport, [5], 100, 4)).toBe(4.5);
    });
});

describe("createSeekBar wheel zoom", () => {
    it("prevents default and emits a cursor-anchored viewport", async () => {
        const audio = new EventTarget() as WebAudioPlayer;
        Object.assign(audio, {
            duration: 10,
            currentTime: 2.5,
            paused: true,
            readyState: 1,
            error: null,
            loop: true,
            pause: vi.fn(),
            play: vi.fn(),
            destroy: vi.fn(),
            setLoopRegion: vi.fn(),
            clearLoopRegion: vi.fn(),
        });
        const seekBarEl = document.createElement("div");
        seekBarEl.getBoundingClientRect = () =>
            ({
                left: 0,
                width: 100,
                top: 0,
                right: 100,
                bottom: 20,
                height: 20,
                x: 0,
                y: 0,
                toJSON: () => ({}),
            }) as DOMRect;
        const loopRegion: LoopRegion = {
            setPreview: vi.fn(),
            setPreviewSeconds: vi.fn(),
            setRegion: vi.fn(),
            getRegion: vi.fn(() => null),
            setViewport: vi.fn(),
            clearRegion: vi.fn(),
            destroy: vi.fn(),
        };
        const onViewport = vi.fn();
        const seekBar = createSeekBar(
            audio,
            seekBarEl,
            loopRegion,
            undefined,
            {},
            onViewport,
        );
        seekBar.setSampleRate(100);

        const ev = new WheelEvent("wheel", {
            deltaY: -120,
            clientX: 25,
            cancelable: true,
        });
        seekBarEl.dispatchEvent(ev);

        expect(ev.defaultPrevented).toBe(true);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const viewport = onViewport.mock.calls.at(-1)?.[0];
        expect(viewport.startSample).toBeGreaterThanOrEqual(0);
        expect(viewport.endSample - viewport.startSample).toBeLessThan(1000);
        expect(seekBarEl.dataset.zoomed).toBe("true");

        seekBar.destroy();
    });

    it("supports programmatic zoom centered on the playhead", async () => {
        const audio = new EventTarget() as WebAudioPlayer;
        Object.assign(audio, {
            duration: 10,
            currentTime: 5,
            paused: true,
            readyState: 1,
            error: null,
            loop: false,
            pause: vi.fn(),
            play: vi.fn(),
            destroy: vi.fn(),
            setLoopRegion: vi.fn(),
            clearLoopRegion: vi.fn(),
        });
        const seekBarEl = document.createElement("div");
        const loopRegion: LoopRegion = {
            setPreview: vi.fn(),
            setPreviewSeconds: vi.fn(),
            setRegion: vi.fn(),
            getRegion: vi.fn(() => null),
            setViewport: vi.fn(),
            clearRegion: vi.fn(),
            destroy: vi.fn(),
        };
        const onViewport = vi.fn();
        const seekBar = createSeekBar(
            audio,
            seekBarEl,
            loopRegion,
            undefined,
            {},
            onViewport,
        );
        seekBar.setSampleRate(100);
        seekBar.zoomAtPlayhead(1.2);

        await new Promise((resolve) => requestAnimationFrame(resolve));
        const viewport = onViewport.mock.calls.at(-1)?.[0];
        expect(viewport.startSample).toBeGreaterThan(0);
        expect(viewport.endSample).toBeLessThan(1000);
        expect(viewport.endSample - viewport.startSample).toBeLessThan(1000);

        seekBar.resetViewport();
        expect(seekBarEl.dataset.zoomed).toBe("false");

        seekBar.destroy();
    });

    it("moves an existing range when dragging inside it", () => {
        const audio = new EventTarget() as WebAudioPlayer;
        Object.assign(audio, {
            duration: 10,
            currentTime: 0,
            paused: true,
            readyState: 1,
            error: null,
            loop: false,
            pause: vi.fn(),
            play: vi.fn(),
            destroy: vi.fn(),
            setLoopRegion: vi.fn(),
            clearLoopRegion: vi.fn(),
        });
        const seekBarEl = document.createElement("div");
        seekBarEl.getBoundingClientRect = () =>
            ({
                left: 0,
                width: 100,
                top: 0,
                right: 100,
                bottom: 20,
                height: 20,
                x: 0,
                y: 0,
                toJSON: () => ({}),
            }) as DOMRect;
        seekBarEl.setPointerCapture = vi.fn();
        seekBarEl.hasPointerCapture = vi.fn(() => true);
        seekBarEl.releasePointerCapture = vi.fn();
        const loopRegion: LoopRegion = {
            setPreview: vi.fn(),
            setPreviewSeconds: vi.fn(),
            setRegion: vi.fn(),
            getRegion: vi.fn(() => ({ startSeconds: 2, endSeconds: 6 })),
            setViewport: vi.fn(),
            clearRegion: vi.fn(),
            destroy: vi.fn(),
        };
        const seekBar = createSeekBar(
            audio,
            seekBarEl,
            loopRegion,
            undefined,
            { rangeSelection: true },
        );

        seekBarEl.dispatchEvent(pointerEvent("pointerdown", 40));
        seekBarEl.dispatchEvent(pointerEvent("pointermove", 50));
        seekBarEl.dispatchEvent(pointerEvent("pointerup", 50));

        expect(loopRegion.clearRegion).not.toHaveBeenCalled();
        expect(loopRegion.setPreviewSeconds).toHaveBeenCalledWith(3, 7);
        expect(loopRegion.setRegion).toHaveBeenCalledWith(3, 7);
        expect(audio.currentTime).toBe(0);

        seekBar.destroy();
    });

    it("snaps a new range endpoint to nearby markers", () => {
        const audio = new EventTarget() as WebAudioPlayer;
        Object.assign(audio, {
            duration: 10,
            currentTime: 0,
            paused: true,
            readyState: 1,
            error: null,
            loop: false,
            pause: vi.fn(),
            play: vi.fn(),
            destroy: vi.fn(),
            setLoopRegion: vi.fn(),
            clearLoopRegion: vi.fn(),
        });
        const seekBarEl = document.createElement("div");
        seekBarEl.getBoundingClientRect = () =>
            ({
                left: 0,
                width: 100,
                top: 0,
                right: 100,
                bottom: 20,
                height: 20,
                x: 0,
                y: 0,
                toJSON: () => ({}),
            }) as DOMRect;
        seekBarEl.setPointerCapture = vi.fn();
        seekBarEl.hasPointerCapture = vi.fn(() => true);
        seekBarEl.releasePointerCapture = vi.fn();
        const loopRegion: LoopRegion = {
            setPreview: vi.fn(),
            setPreviewSeconds: vi.fn(),
            setRegion: vi.fn(),
            getRegion: vi.fn(() => null),
            setViewport: vi.fn(),
            clearRegion: vi.fn(),
            destroy: vi.fn(),
        };
        const seekBar = createSeekBar(
            audio,
            seekBarEl,
            loopRegion,
            undefined,
            {
                rangeSelection: true,
                snapToMarkers: true,
                snapMarkers: [2, 5],
            },
        );

        seekBarEl.dispatchEvent(pointerEvent("pointerdown", 19));
        seekBarEl.dispatchEvent(pointerEvent("pointermove", 49));
        seekBarEl.dispatchEvent(pointerEvent("pointerup", 49));

        expect(loopRegion.setRegion).toHaveBeenCalledWith(2, 5);
        expect(audio.currentTime).toBe(2);

        seekBar.destroy();
    });
});

function pointerEvent(type: string, clientX: number): Event {
    const event = new MouseEvent(type, {
        clientX,
        button: 0,
        bubbles: true,
        cancelable: true,
    }) as MouseEvent & { pointerId: number };
    Object.defineProperty(event, "pointerId", { value: 1 });
    return event;
}
