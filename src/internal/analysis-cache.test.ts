import { afterEach, describe, expect, it, vi } from "vitest";
import {
    createAnalysisCacheStore,
    estimateWaveformBytes,
    estimateSpectrogramBytes,
    makeAnalysisCacheKey,
    normalizeAnalysisCacheOptions,
} from "./analysis-cache";

describe("analysis cache", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("normalizes defaults and disabled options", () => {
        expect(normalizeAnalysisCacheOptions(undefined)).toMatchObject({
            enabled: true,
            namespace: "default",
        });
        expect(normalizeAnalysisCacheOptions(false)).toEqual({
            enabled: false,
            maxBytes: 0,
            namespace: "default",
        });
    });

    it("includes source identity fields in the cache key", () => {
        const a = makeAnalysisCacheKey({
            name: "a.wav",
            sizeBytes: 10,
            mimeType: "audio/wav",
            durationSeconds: 1,
        });
        const b = makeAnalysisCacheKey({
            name: "b.wav",
            sizeBytes: 10,
            mimeType: "audio/wav",
            durationSeconds: 1,
        });
        expect(a).not.toBe(b);
    });

    it("returns no store when IndexedDB is unavailable", () => {
        vi.stubGlobal("indexedDB", undefined);
        expect(
            createAnalysisCacheStore({
                enabled: true,
                maxBytes: 1,
                namespace: "test",
            }),
        ).toBeNull();
    });

    it("estimates typed-array waveform bytes", () => {
        expect(
            estimateWaveformBytes({
                formatVersion: 1,
                sampleRate: 1,
                totalSamples: 2,
                baseSamplesPerBucket: 1,
                levels: [
                    {
                        samplesPerBucket: 1,
                        min: new Float32Array(2),
                        max: new Float32Array(2),
                    },
                ],
            }),
        ).toBeGreaterThan(64);
    });

    it("estimates typed-array spectrogram bytes", () => {
        expect(
            estimateSpectrogramBytes({
                formatVersion: 1,
                sampleRate: 44100,
                durationSeconds: 1,
                framesPerCol: 1,
                decodedCols: 2,
                totalCols: 2,
                numBins: 256,
                rgba: new Uint8ClampedArray(2 * 256 * 4),
            }),
        ).toBeGreaterThan(2 * 256 * 4);
    });
});
