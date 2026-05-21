import { describe, expect, it } from "vitest";
import { WaveformPyramid } from "./waveform-pyramid";

describe("WaveformPyramid", () => {
    it("builds base and coarser min/max levels", () => {
        const p = new WaveformPyramid(2);
        p.init(8);
        p.appendSamples([Float32Array.from([0.5, -0.25, 0.75, -1])]);
        p.finalize();

        expect(p.baseCount).toBe(2);
        expect(p.levels[0].peaks.minAt(0)).toBeCloseTo(-0.25);
        expect(p.levels[0].peaks.maxAt(0)).toBeCloseTo(0.5);
        expect(p.levels[1].peaks.minAt(0)).toBeCloseTo(-1);
        expect(p.levels[1].peaks.maxAt(0)).toBeCloseTo(0.75);
    });

    it("selects a nearby level and returns visible bins", () => {
        const p = new WaveformPyramid(2);
        p.init(8);
        p.appendSamples([Float32Array.from([1, -1, 0.5, -0.5, 0.25, -0.25, 0.1, -0.1])]);
        p.finalize();

        const level = p.levelForSamplesPerPixel(4);
        expect(level?.samplesPerBucket).toBe(4);

        const bins = p.envelopeBins({
            startSample: 0,
            endSample: 8,
            targetPoints: 2,
            samplesPerPixel: 4,
        });
        expect(bins).toHaveLength(2);
        expect(bins[0]).toMatchObject({
            startSample: 0,
            endSample: 4,
            minValue: -1,
            maxValue: 1,
        });
    });

    it("round trips through the serialized cache shape", () => {
        const p = new WaveformPyramid(2);
        p.init(8);
        p.appendSamples([Float32Array.from([0, 1, 0, -1])]);
        const restored = WaveformPyramid.deserialize(p.serialize());
        expect(restored?.baseCount).toBe(2);
        expect(restored?.levels[0].peaks.maxAt(0)).toBe(1);
    });
});
