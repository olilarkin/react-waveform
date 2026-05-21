import { describe, it, expect, vi } from "vitest";
import { createSeekBar, followViewportForSample, gestureKind } from "./seek-bar";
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
});
