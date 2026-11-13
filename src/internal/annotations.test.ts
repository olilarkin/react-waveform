import { describe, expect, it } from "vitest";
import {
    envelopeStops,
    mapAnnotationLanes,
    resolveLaneSpans,
    type AnnotationLaneInput,
} from "./annotations";
import { clampViewport, fullViewport } from "./viewport";

describe("resolveLaneSpans", () => {
    it("returns an empty array for no spans", () => {
        expect(resolveLaneSpans([])).toEqual([]);
    });

    it("keeps a single full-duration span unchanged", () => {
        expect(resolveLaneSpans([{ start: 0, end: 180 }])).toEqual([
            { start: 0, end: 180 },
        ]);
    });

    it("truncates an overlapping span at the next span's start", () => {
        expect(
            resolveLaneSpans([
                { start: 0, end: 10 },
                { start: 5, end: 20 },
            ]),
        ).toEqual([
            { start: 0, end: 5 },
            { start: 5, end: 20 },
        ]);
    });

    it("de-duplicates spans with identical starts, keeping the first", () => {
        expect(
            resolveLaneSpans([
                { start: 0, end: 10 },
                { start: 0, end: 5 },
            ]),
        ).toEqual([{ start: 0, end: 10 }]);
    });

    it("sorts unordered spans before truncating", () => {
        expect(
            resolveLaneSpans([
                { start: 5, end: 20 },
                { start: 0, end: 10 },
            ]),
        ).toEqual([
            { start: 0, end: 5 },
            { start: 5, end: 20 },
        ]);
    });

    it("drops a span whose truncated length is zero or negative", () => {
        expect(
            resolveLaneSpans([
                { start: 0, end: 100 },
                { start: 10, end: 12 },
                { start: 10.0000001, end: 50 },
            ]),
        ).toEqual([
            { start: 0, end: 10 },
            { start: 10, end: 10.0000001 },
            { start: 10.0000001, end: 50 },
        ]);
    });

    it("drops a zero-length input span", () => {
        expect(resolveLaneSpans([{ start: 5, end: 5 }])).toEqual([]);
    });
});

describe("envelopeStops", () => {
    it("returns [] for an absent envelope", () => {
        expect(envelopeStops(undefined, 10)).toEqual([]);
    });

    it("returns [] for an empty envelope", () => {
        expect(envelopeStops([], 10)).toEqual([]);
    });

    it("returns [] for non-positive duration", () => {
        expect(envelopeStops([{ time: 0, value: 1 }], 0)).toEqual([]);
        expect(envelopeStops([{ time: 0, value: 1 }], -5)).toEqual([]);
    });

    it("normalizes times to offsets over the duration", () => {
        expect(
            envelopeStops(
                [
                    { time: 0, value: 0 },
                    { time: 5, value: 0.5 },
                    { time: 10, value: 1 },
                ],
                10,
            ),
        ).toEqual([
            { offset: 0, opacity: 0 },
            { offset: 0.5, opacity: 0.5 },
            { offset: 1, opacity: 1 },
        ]);
    });

    it("clamps out-of-range times and opacities and sorts by offset", () => {
        expect(
            envelopeStops(
                [
                    { time: 20, value: 2 },
                    { time: 0, value: 0.25 },
                ],
                10,
            ),
        ).toEqual([
            { offset: 0, opacity: 0.25 },
            { offset: 1, opacity: 1 },
        ]);
    });
});

describe("mapAnnotationLanes", () => {
    const sampleRate = 100;
    const duration = 10;
    const total = duration * sampleRate;
    const full = fullViewport(sampleRate, total);

    const lanes: AnnotationLaneInput[] = [
        {
            id: "verse",
            label: "Verse",
            spans: [{ startSeconds: 0, endSeconds: 4 }],
        },
        {
            id: "chorus",
            spans: [{ startSeconds: 6, endSeconds: 10 }],
        },
    ];

    it("returns [] when there are no lanes", () => {
        expect(mapAnnotationLanes([], duration, sampleRate, full)).toEqual([]);
    });

    it("returns [] when neither a viewport nor a usable duration is known", () => {
        expect(mapAnnotationLanes(lanes, 0, sampleRate, null)).toEqual([]);
    });

    it("falls back to the full viewport when none is supplied", () => {
        const mapped = mapAnnotationLanes(lanes, duration, sampleRate, null);
        expect(mapped[0].spans[0].startProgress).toBe(0);
        expect(mapped[0].spans[0].endProgress).toBeCloseTo(0.4, 10);
    });

    it("maps spans to progress across the full viewport", () => {
        const mapped = mapAnnotationLanes(lanes, duration, sampleRate, full);
        expect(mapped).toHaveLength(2);
        expect(mapped[0].id).toBe("verse");
        expect(mapped[0].label).toBe("Verse");
        expect(mapped[1].label).toBeUndefined();
        expect(mapped[1].spans[0].startProgress).toBeCloseTo(0.6, 10);
        expect(mapped[1].spans[0].endProgress).toBe(1);
    });

    it("resolves normalized span bounds against the duration", () => {
        const mapped = mapAnnotationLanes(
            [{ id: "a", spans: [{ startNormalized: 0.25, endNormalized: 0.5 }] }],
            duration,
            sampleRate,
            full,
        );
        expect(mapped[0].spans[0].startProgress).toBeCloseTo(0.25, 10);
        expect(mapped[0].spans[0].endProgress).toBeCloseTo(0.5, 10);
    });

    it("normalizes a reversed span", () => {
        const mapped = mapAnnotationLanes(
            [{ id: "a", spans: [{ startSeconds: 8, endSeconds: 2 }] }],
            duration,
            sampleRate,
            full,
        );
        expect(mapped[0].spans[0].startProgress).toBeCloseTo(0.2, 10);
        expect(mapped[0].spans[0].endProgress).toBeCloseTo(0.8, 10);
    });

    it("drops a span with no resolvable bounds", () => {
        const mapped = mapAnnotationLanes(
            [{ id: "a", spans: [{ startSeconds: 1 }] }],
            duration,
            sampleRate,
            full,
        );
        expect(mapped[0].spans).toEqual([]);
    });

    it("clips spans to a zoomed viewport and drops those outside it", () => {
        // Visible window is 5s..7s, so "verse" (0..4) falls away entirely and
        // "chorus" (6..10) is clipped to the right half of the view.
        const zoomed = clampViewport(500, 700, sampleRate, total);
        const mapped = mapAnnotationLanes(lanes, duration, sampleRate, zoomed);
        expect(mapped).toHaveLength(2);
        expect(mapped[0].spans).toEqual([]);
        expect(mapped[1].spans[0].startProgress).toBeCloseTo(0.5, 10);
        expect(mapped[1].spans[0].endProgress).toBe(1);
    });

    it("keeps a lane with no visible spans so rows stay aligned", () => {
        const zoomed = clampViewport(500, 700, sampleRate, total);
        const mapped = mapAnnotationLanes(lanes, duration, sampleRate, zoomed);
        expect(mapped.map((lane) => lane.id)).toEqual(["verse", "chorus"]);
    });

    it("omits a lane marked not visible", () => {
        const mapped = mapAnnotationLanes(
            [{ ...lanes[0], visible: false }, lanes[1]],
            duration,
            sampleRate,
            full,
        );
        expect(mapped.map((lane) => lane.id)).toEqual(["chorus"]);
    });

    it("resolves overlapping spans within a lane before mapping", () => {
        const mapped = mapAnnotationLanes(
            [{
                id: "a",
                spans: [
                    { startSeconds: 0, endSeconds: 10 },
                    { startSeconds: 5, endSeconds: 10 },
                ],
            }],
            duration,
            sampleRate,
            full,
        );
        expect(mapped[0].spans).toHaveLength(2);
        expect(mapped[0].spans[0].endProgress).toBeCloseTo(0.5, 10);
        expect(mapped[0].spans[1].startProgress).toBeCloseTo(0.5, 10);
    });
});

describe("annotation span backgrounds", () => {
    const sampleRate = 100;
    const duration = 10;
    const total = duration * sampleRate;
    const full = fullViewport(sampleRate, total);

    const background = (
        lane: AnnotationLaneInput,
        viewport = full,
        spanIndex = 0,
    ): string =>
        mapAnnotationLanes([lane], duration, sampleRate, viewport)[0].spans[spanIndex]
            .background;

    it("uses a flat fill when the lane has no envelope", () => {
        expect(
            background({ id: "a", spans: [{ startSeconds: 0, endSeconds: 10 }] }),
        ).toBe("var(--wr-annotation-fill)");
    });

    it("uses the lane colour when given", () => {
        expect(
            background({
                id: "a",
                color: "#ff0000",
                spans: [{ startSeconds: 0, endSeconds: 10 }],
            }),
        ).toBe("#ff0000");
    });

    it("builds a gradient in span-local coordinates", () => {
        expect(
            background({
                id: "a",
                color: "red",
                spans: [{ startSeconds: 0, endSeconds: 10 }],
                envelope: [
                    { seconds: 0, value: 0 },
                    { seconds: 10, value: 1 },
                ],
            }),
        ).toBe(
            "linear-gradient(to right, color-mix(in srgb, red 0%, transparent) 0%, red 100%)",
        );
    });

    it("re-expresses envelope stops relative to a partial span", () => {
        // Envelope spans the file; the span covers only its second half, so the
        // midpoint stop lands at the span's left edge.
        expect(
            background({
                id: "a",
                color: "red",
                spans: [{ startSeconds: 5, endSeconds: 10 }],
                envelope: [
                    { seconds: 0, value: 1 },
                    { seconds: 5, value: 0.5 },
                    { seconds: 10, value: 0 },
                ],
            }),
        ).toBe(
            "linear-gradient(to right, color-mix(in srgb, red 50%, transparent) 0%, color-mix(in srgb, red 0%, transparent) 100%)",
        );
    });

    it("shades a span flatly when the envelope has a single point", () => {
        expect(
            background({
                id: "a",
                color: "red",
                spans: [{ startSeconds: 0, endSeconds: 10 }],
                envelope: [{ seconds: 5, value: 0.5 }],
            }),
        ).toBe(
            "linear-gradient(to right, color-mix(in srgb, red 50%, transparent) 0%, color-mix(in srgb, red 50%, transparent) 100%)",
        );
    });

    it("keeps stop positions correct when a span is clipped by the viewport", () => {
        // Zoomed to 5s..10s: the span 0..10 renders clipped to the whole view,
        // and the envelope's 5s midpoint must land at the view's left edge.
        const zoomed = clampViewport(500, 1000, sampleRate, total);
        expect(
            background(
                {
                    id: "a",
                    color: "red",
                    spans: [{ startSeconds: 0, endSeconds: 10 }],
                    envelope: [
                        { seconds: 0, value: 1 },
                        { seconds: 5, value: 0.5 },
                        { seconds: 10, value: 0 },
                    ],
                },
                zoomed,
            ),
        ).toBe(
            "linear-gradient(to right, color-mix(in srgb, red 50%, transparent) 0%, color-mix(in srgb, red 0%, transparent) 100%)",
        );
    });

    it("interpolates the envelope at a clipped edge with no stop on it", () => {
        // Zoomed to 5s..10s over a span covering the whole file. The envelope
        // ramps 0 -> 1 with no point at 5s, so the visible left edge must be the
        // interpolated 0.5 rather than the outside stop's 0.
        const zoomed = clampViewport(500, 1000, sampleRate, total);
        expect(
            background(
                {
                    id: "a",
                    color: "red",
                    spans: [{ startSeconds: 0, endSeconds: 10 }],
                    envelope: [
                        { seconds: 0, value: 0 },
                        { seconds: 10, value: 1 },
                    ],
                },
                zoomed,
            ),
        ).toBe(
            "linear-gradient(to right, color-mix(in srgb, red 50%, transparent) 0%, red 100%)",
        );
    });

    it("interpolates both edges when the view sits between two stops", () => {
        // Visible 2.5s..5s of a 0 -> 1 ramp: edges at 0.25 and 0.5, no stop of
        // the original envelope surviving in between.
        const zoomed = clampViewport(250, 500, sampleRate, total);
        expect(
            background(
                {
                    id: "a",
                    color: "red",
                    spans: [{ startSeconds: 0, endSeconds: 10 }],
                    envelope: [
                        { seconds: 0, value: 0 },
                        { seconds: 10, value: 1 },
                    ],
                },
                zoomed,
            ),
        ).toBe(
            "linear-gradient(to right, color-mix(in srgb, red 25%, transparent) 0%, color-mix(in srgb, red 50%, transparent) 100%)",
        );
    });

    it("drops envelope stops that fall outside the visible span", () => {
        // A dense envelope zoomed into should not emit every point: only the two
        // interpolated edges plus whatever genuinely falls inside the view.
        const zoomed = clampViewport(500, 700, sampleRate, total);
        const envelope = Array.from({ length: 101 }, (_, i) => ({
            seconds: i / 10,
            value: i / 100,
        }));
        const result = background(
            { id: "a", color: "red", spans: [{ startSeconds: 0, endSeconds: 10 }], envelope },
            zoomed,
        );
        // Edges at 5s and 7s, plus the 19 original points strictly between them.
        expect(result.split("transparent)").length - 1).toBe(21);
        expect(result).toContain("color-mix(in srgb, red 50%, transparent) 0%");
        expect(result.endsWith("color-mix(in srgb, red 70%, transparent) 100%)")).toBe(true);
    });

    it("resolves normalized envelope times", () => {
        expect(
            background({
                id: "a",
                color: "red",
                spans: [{ startSeconds: 0, endSeconds: 10 }],
                envelope: [
                    { normalized: 0, value: 1 },
                    { normalized: 1, value: 0 },
                ],
            }),
        ).toBe(
            "linear-gradient(to right, red 0%, color-mix(in srgb, red 0%, transparent) 100%)",
        );
    });

    it("ignores envelope points with no resolvable time", () => {
        expect(
            background({
                id: "a",
                color: "red",
                spans: [{ startSeconds: 0, endSeconds: 10 }],
                envelope: [{ value: 0.5 }],
            }),
        ).toBe("red");
    });
});
