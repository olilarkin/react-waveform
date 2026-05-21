import { GrowablePeaks } from "./growable-peaks";

export type WaveformPyramidLevel = {
    samplesPerBucket: number;
    peaks: GrowablePeaks;
};

export type WaveformEnvelopeBin = {
    startSample: number;
    endSample: number;
    minValue: number;
    maxValue: number;
};

export type SerializedWaveformPyramid = {
    formatVersion: 1;
    sampleRate: number;
    totalSamples: number;
    baseSamplesPerBucket: number;
    levels: Array<{
        samplesPerBucket: number;
        min: Float32Array;
        max: Float32Array;
    }>;
};

export class WaveformPyramid {
    readonly levels: WaveformPyramidLevel[];
    totalSamples = 0;
    sampleRate = 0;

    private pendingBaseCount = 0;
    private pendingBaseMin = Infinity;
    private pendingBaseMax = -Infinity;
    private pendingByLevel: Array<{ min: number; max: number } | null> = [null];

    constructor(
        readonly baseSamplesPerBucket = 32,
        initialBaseBuckets = 4096,
    ) {
        this.levels = [
            {
                samplesPerBucket: Math.max(1, baseSamplesPerBucket),
                peaks: new GrowablePeaks(initialBaseBuckets),
            },
        ];
    }

    get baseCount(): number {
        return this.levels[0]?.peaks.count ?? 0;
    }

    init(sampleRate: number): void {
        this.sampleRate = sampleRate;
    }

    appendSamples(channels: Float32Array[]): void {
        const numChannels = channels.length;
        if (numChannels === 0) return;
        const sampleCount = channels[0]?.length ?? 0;
        if (sampleCount === 0) return;

        for (let i = 0; i < sampleCount; i++) {
            let mn = Infinity;
            let mx = -Infinity;
            for (let c = 0; c < numChannels; c++) {
                const v = channels[c][i];
                if (v < mn) mn = v;
                if (v > mx) mx = v;
            }
            this.appendSampleMinMax(mn, mx);
        }
        this.totalSamples += sampleCount;
    }

    finalize(): void {
        if (this.pendingBaseCount > 0) {
            this.emitBase(this.pendingBaseMin, this.pendingBaseMax);
            this.pendingBaseCount = 0;
            this.pendingBaseMin = Infinity;
            this.pendingBaseMax = -Infinity;
        }
        for (let level = 1; level < this.pendingByLevel.length; level++) {
            const pending = this.pendingByLevel[level];
            if (!pending) continue;
            this.levels[level].peaks.append(pending.min, pending.max);
            this.pendingByLevel[level] = null;
        }
    }

    envelopeBins(opts: {
        startSample: number;
        endSample: number;
        targetPoints: number;
        samplesPerPixel: number;
        maximumSamplesPerBucket?: number;
    }): WaveformEnvelopeBin[] {
        const level = this.levelForSamplesPerPixel(opts.samplesPerPixel);
        if (!level) return [];
        if (
            opts.maximumSamplesPerBucket !== undefined &&
            level.samplesPerBucket > opts.maximumSamplesPerBucket
        ) {
            return [];
        }
        const pairs = level.peaks;
        if (pairs.count === 0) return [];

        const startSample = Math.max(0, Math.min(opts.startSample, this.totalSamples));
        const endSample = Math.max(startSample, Math.min(opts.endSample, this.totalSamples));
        if (endSample <= startSample) return [];

        const bucket = level.samplesPerBucket;
        const firstIndex = Math.max(0, Math.min(pairs.count - 1, Math.floor(startSample / bucket)));
        const lastIndexExclusive = Math.max(
            firstIndex + 1,
            Math.min(pairs.count, Math.ceil(endSample / bucket)),
        );
        const visibleCount = lastIndexExclusive - firstIndex;
        const grouping = Math.max(1, Math.ceil(visibleCount / Math.max(1, opts.targetPoints)));
        const bins: WaveformEnvelopeBin[] = [];

        for (let pairIndex = firstIndex; pairIndex < lastIndexExclusive; pairIndex += grouping) {
            const groupEnd = Math.min(lastIndexExclusive, pairIndex + grouping);
            let minValue = Infinity;
            let maxValue = -Infinity;
            for (let i = pairIndex; i < groupEnd; i++) {
                const mn = pairs.minAt(i);
                const mx = pairs.maxAt(i);
                if (mn < minValue) minValue = mn;
                if (mx > maxValue) maxValue = mx;
            }
            bins.push({
                startSample: pairIndex * bucket,
                endSample: Math.min(this.totalSamples, groupEnd * bucket),
                minValue: minValue === Infinity ? 0 : minValue,
                maxValue: maxValue === -Infinity ? 0 : maxValue,
            });
        }
        return bins;
    }

    levelForSamplesPerPixel(samplesPerPixel: number): WaveformPyramidLevel | null {
        if (this.levels.length === 0) return null;
        const target = Math.max(1, samplesPerPixel);
        let best = this.levels[0];
        let bestDistance = Infinity;
        for (const level of this.levels) {
            if (level.peaks.count === 0) continue;
            const distance = Math.abs(
                Math.log2(Math.max(1, level.samplesPerBucket)) - Math.log2(target),
            );
            if (distance < bestDistance) {
                best = level;
                bestDistance = distance;
            }
        }
        return bestDistance === Infinity ? null : best;
    }

    serialize(): SerializedWaveformPyramid {
        this.finalize();
        return {
            formatVersion: 1,
            sampleRate: this.sampleRate,
            totalSamples: this.totalSamples,
            baseSamplesPerBucket: this.baseSamplesPerBucket,
            levels: this.levels.map((level) => ({
                samplesPerBucket: level.samplesPerBucket,
                min: level.peaks.minArray(),
                max: level.peaks.maxArray(),
            })),
        };
    }

    static deserialize(data: SerializedWaveformPyramid): WaveformPyramid | null {
        if (data.formatVersion !== 1) return null;
        const pyramid = new WaveformPyramid(data.baseSamplesPerBucket);
        pyramid.sampleRate = data.sampleRate;
        pyramid.totalSamples = data.totalSamples;
        pyramid.levels.length = 0;
        for (const level of data.levels) {
            const peaks = GrowablePeaks.fromArrays(level.min, level.max);
            pyramid.levels.push({
                samplesPerBucket: level.samplesPerBucket,
                peaks,
            });
        }
        return pyramid;
    }

    private appendSampleMinMax(min: number, max: number): void {
        if (min < this.pendingBaseMin) this.pendingBaseMin = min;
        if (max > this.pendingBaseMax) this.pendingBaseMax = max;
        this.pendingBaseCount++;
        if (this.pendingBaseCount >= this.baseSamplesPerBucket) {
            this.emitBase(this.pendingBaseMin, this.pendingBaseMax);
            this.pendingBaseCount = 0;
            this.pendingBaseMin = Infinity;
            this.pendingBaseMax = -Infinity;
        }
    }

    private emitBase(min: number, max: number): void {
        this.levels[0].peaks.append(min, max);
        this.appendPairToNextLevel(1, min, max);
    }

    private appendPairToNextLevel(levelIndex: number, min: number, max: number): void {
        if (!this.levels[levelIndex]) {
            const prev = this.levels[levelIndex - 1];
            this.levels[levelIndex] = {
                samplesPerBucket: prev.samplesPerBucket * 2,
                peaks: new GrowablePeaks(Math.max(2, Math.ceil(prev.peaks.count / 2))),
            };
            this.pendingByLevel[levelIndex] = null;
        }

        const pending = this.pendingByLevel[levelIndex];
        if (!pending) {
            this.pendingByLevel[levelIndex] = { min, max };
            return;
        }

        const combinedMin = Math.min(pending.min, min);
        const combinedMax = Math.max(pending.max, max);
        this.levels[levelIndex].peaks.append(combinedMin, combinedMax);
        this.pendingByLevel[levelIndex] = null;
        this.appendPairToNextLevel(levelIndex + 1, combinedMin, combinedMax);
    }
}
