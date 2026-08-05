import { render, screen, waitFor } from "@testing-library/react";
import { fireEvent } from "@testing-library/react";
import React, { createRef } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import {
    WaveformSpectrogramPlayer,
    type WaveformSpectrogramPlayerHandle,
} from "./WaveformSpectrogramPlayer";

const destroy = vi.fn();
const play = vi.fn(async () => undefined);
const pause = vi.fn();
const zoomIn = vi.fn();
const zoomOut = vi.fn();
const resetZoom = vi.fn();
const setSnapMarkers = vi.fn();
const setRegion = vi.fn();
const clearRegion = vi.fn();
const getRegion = vi.fn(() => null);
let latestObserver: {
    onAnalysisDone?: () => void;
    onRegion?: (startSeconds: number, endSeconds: number) => void;
    onRegionCleared?: () => void;
    onViewport?: (viewport: {
        startSample: number;
        endSample: number;
        sampleRate: number;
        totalSamples: number;
    }) => void;
} | null = null;
let latestOptions: unknown = null;
const mockAudio = new EventTarget() as EventTarget & {
    duration: number;
    readyState: number;
    currentTime: number;
    paused: boolean;
    play: typeof play;
    pause: typeof pause;
};

vi.mock("../internal/source-loader", () => ({
    loadAudioSource: vi.fn(async () => ({
        source: {},
        store: {},
        chunkBus: {},
        format: null,
        name: "fixture.wav",
        sizeBytes: 1234,
        mimeType: "audio/wav",
    })),
}));

vi.mock("../internal/player", () => ({
    createPlayer: vi.fn(async (...args: unknown[]) => {
        latestObserver = args[12] as typeof latestObserver;
        latestOptions = args[13];
        return {
            destroy,
            audio: mockAudio,
            worker: {},
            zoomIn,
            zoomOut,
            resetZoom,
            setSnapMarkers,
            loopRegion: {
                setRegion,
                clearRegion,
                getRegion,
            },
        };
    }),
}));

beforeEach(() => {
    destroy.mockClear();
    play.mockClear();
    pause.mockClear();
    zoomIn.mockClear();
    zoomOut.mockClear();
    resetZoom.mockClear();
    setSnapMarkers.mockClear();
    setRegion.mockClear();
    clearRegion.mockClear();
    getRegion.mockClear();
    getRegion.mockReturnValue(null);
    latestObserver = null;
    latestOptions = null;
    mockAudio.duration = 12.5;
    mockAudio.readyState = 1;
    mockAudio.currentTime = 0;
    mockAudio.paused = true;
    mockAudio.play = play;
    mockAudio.pause = pause;
    Element.prototype.setPointerCapture ??= vi.fn();
    Element.prototype.releasePointerCapture ??= vi.fn();
    Element.prototype.hasPointerCapture ??= vi.fn(() => true);
});

test("shows visual loading until analysis completes", async () => {
    const { container } = render(
        <WaveformSpectrogramPlayer
            source={new Blob(["data"], { type: "audio/wav" })}
        />,
    );

    await waitFor(() => expect(screen.getByText("Analyzing audio")).not.toBeNull());
    const seekBar = container.querySelector("#seek-bar");
    expect(seekBar?.getAttribute("data-visuals-ready")).toBeNull();

    latestObserver?.onAnalysisDone?.();

    await waitFor(() =>
        expect(seekBar?.getAttribute("data-visuals-ready")).toBe("true"),
    );
    expect(screen.getByText("Analyzing audio").parentElement?.hasAttribute("hidden")).toBe(true);
});

test("renders built-in controls and placeholder metadata", () => {
    render(<WaveformSpectrogramPlayer metadata={{ name: "empty.wav" }} />);

    expect(screen.getByRole("button", { name: "Play" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("empty.wav")).not.toBeNull();
    expect(screen.getAllByText("00:00.000").length).toBeGreaterThan(0);
});

test("loads source and exposes imperative controls", async () => {
    const ref = createRef<WaveformSpectrogramPlayerHandle>();
    const onReady = vi.fn();
    render(
        <WaveformSpectrogramPlayer
            ref={ref}
            source={new Blob(["data"], { type: "audio/wav" })}
            onReady={onReady}
        />,
    );

    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());
    expect(latestOptions).toMatchObject({
        rangeSelection: false,
        loopPlayback: false,
        analysisCache: {
            config: {
                enabled: true,
                namespace: "default",
            },
            keyInput: {
                name: "fixture.wav",
                sizeBytes: 1234,
                mimeType: "audio/wav",
            },
        },
    });
    mockAudio.dispatchEvent(new Event("loadedmetadata"));

    await waitFor(() =>
        expect(onReady).toHaveBeenCalledWith({
            duration: 12.5,
            name: "fixture.wav",
            sizeBytes: 1234,
            mimeType: "audio/wav",
        }),
    );

    await ref.current?.play();
    ref.current?.pause();
    ref.current?.seek(3);
    ref.current?.zoomIn();
    ref.current?.zoomOut();
    ref.current?.resetZoom();
    ref.current?.setLoopRegion(1, 2);
    ref.current?.setRangeNormalized(0.2, 0.4);
    ref.current?.setRangeCenterSpan(6, 2);
    ref.current?.clearLoopRegion();

    expect(play).toHaveBeenCalled();
    expect(pause).toHaveBeenCalled();
    expect(zoomIn).toHaveBeenCalled();
    expect(zoomOut).toHaveBeenCalled();
    expect(resetZoom).toHaveBeenCalled();
    expect(mockAudio.currentTime).toBe(3);
    expect(setRegion).toHaveBeenCalledWith(1, 2);
    expect(setRegion).toHaveBeenCalledWith(2.5, 5);
    expect(setRegion).toHaveBeenCalledWith(5, 7);
    expect(clearRegion).toHaveBeenCalled();
});

test("passes independent range selection and loop playback options", async () => {
    render(
        <WaveformSpectrogramPlayer
            source={new Blob(["data"], { type: "audio/wav" })}
            rangeSelection
            loopPlayback
            followPlayback={{ enabled: true, resumeDelayMs: 500 }}
        />,
    );

    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());
    expect(latestOptions).toMatchObject({
        rangeSelection: true,
        loopPlayback: true,
        followPlayback: { enabled: true, resumeDelayMs: 500 },
    });
});

test("supports controlled range selection and range callbacks", async () => {
    const onRangeChange = vi.fn();
    const source = new Blob(["data"], { type: "audio/wav" });
    const { rerender } = render(
        <WaveformSpectrogramPlayer
            source={source}
            range={{ startSeconds: 1, endSeconds: 4 }}
            onRangeChange={onRangeChange}
        />,
    );

    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());
    mockAudio.dispatchEvent(new Event("loadedmetadata"));

    await waitFor(() =>
        expect(setRegion).toHaveBeenCalledWith(1, 4, false),
    );

    rerender(
        <WaveformSpectrogramPlayer
            source={source}
            range={{ startSeconds: 2, endSeconds: 5 }}
            onRangeChange={onRangeChange}
        />,
    );

    await waitFor(() =>
        expect(setRegion).toHaveBeenCalledWith(2, 5, false),
    );

    latestObserver?.onRegion?.(3, 6);
    expect(onRangeChange).toHaveBeenLastCalledWith({
        startSeconds: 3,
        endSeconds: 6,
    });

    latestObserver?.onRegionCleared?.();
    expect(onRangeChange).toHaveBeenLastCalledWith(null);
});

test("toggles playback with the space bar", async () => {
    render(
        <WaveformSpectrogramPlayer
            source={new Blob(["data"], { type: "audio/wav" })}
        />,
    );

    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " " }));
    expect(play).toHaveBeenCalledTimes(1);

    mockAudio.paused = false;
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " " }));
    expect(pause).toHaveBeenCalledTimes(1);
});

test("toggles between waveform, spectrum, and both display modes", () => {
    const { container } = render(
        <WaveformSpectrogramPlayer
            metadata={{ name: "empty.wav" }}
            defaultViewMode="waveform"
        />,
    );
    const seekBar = container.querySelector("#seek-bar");
    expect(seekBar?.getAttribute("data-view-mode")).toBe("waveform");

    fireEvent.click(screen.getByRole("button", { name: "Spectrum" }));
    expect(seekBar?.getAttribute("data-view-mode")).toBe("spectrum");

    fireEvent.click(screen.getByRole("button", { name: "Both" }));
    expect(seekBar?.getAttribute("data-view-mode")).toBe("both");
});

test("applies appearance options as css variables", () => {
    const { container } = render(
        <WaveformSpectrogramPlayer
            metadata={{ name: "empty.wav" }}
            appearance={{
                accentColor: "#123456",
                textColor: "#abcdef",
                backgroundColor: "#f4f4f4",
                playheadColor: "#ff0000",
                rangeFillColor: "rgba(255, 0, 0, 0.2)",
                rangeHandleColor: "#00ff00",
                spectrogramBackgroundColor: "#101010",
            }}
        />,
    );
    const player = container.querySelector<HTMLElement>(".wr-player");
    expect(player?.style.getPropertyValue("--wr-color-accent")).toBe("#123456");
    expect(player?.style.getPropertyValue("--wr-color-text")).toBe("#abcdef");
    expect(player?.style.getPropertyValue("--wr-color-background")).toBe("#f4f4f4");
    expect(player?.style.getPropertyValue("--wr-playhead-color")).toBe("#ff0000");
    expect(player?.style.getPropertyValue("--wr-range-fill")).toBe("rgba(255, 0, 0, 0.2)");
    expect(player?.style.getPropertyValue("--wr-range-handle")).toBe("#00ff00");
    expect(player?.style.getPropertyValue("--wr-spectrogram-background")).toBe("#101010");
});

test("applies timeline options as css variables and can hide the strip", () => {
    const { container, rerender } = render(
        <WaveformSpectrogramPlayer
            metadata={{ name: "empty.wav" }}
            timelineOptions={{
                height: 42,
                backgroundColor: "#20242c",
                textColor: "#f8fafc",
                borderColor: "#475569",
            }}
        />,
    );
    const player = container.querySelector<HTMLElement>(".wr-player");
    expect(player?.style.getPropertyValue("--wr-timeline-height")).toBe("42px");
    expect(player?.style.getPropertyValue("--wr-timeline-background")).toBe("#20242c");
    expect(player?.style.getPropertyValue("--wr-timeline-color")).toBe("#f8fafc");
    expect(player?.style.getPropertyValue("--wr-timeline-border")).toBe("#475569");
    expect(container.querySelector(".wr-timeline-strip")).not.toBeNull();

    rerender(
        <WaveformSpectrogramPlayer
            metadata={{ name: "empty.wav" }}
            timelineOptions={{ visible: false }}
        />,
    );
    expect(player?.style.getPropertyValue("--wr-timeline-height")).toBe("0px");
    expect(container.querySelector(".wr-timeline-strip")).toBeNull();
});

test("applies overlay options to hover text and markers", async () => {
    const { container } = render(
        <WaveformSpectrogramPlayer
            source={new Blob(["data"], { type: "audio/wav" })}
            overlayOptions={{
                hoverTextColor: "#f8fafc",
                hoverTextBackgroundColor: "rgba(0, 0, 0, 0.3)",
                hoverTextShadow: false,
                markerTop: 18,
                markerColor: "#ff00aa",
                markerLabelColor: "#00ffee",
                markerLabelShadow: true,
                markerLabelShadowColor: "#101010",
                locatorLabelColor: "#ffaa00",
                locatorLabelShadow: false,
                rangeFillColor: "#ff00aa",
                rangeFillOpacity: 0.25,
                rangeHandleColor: "#ff00aa",
            }}
            markerLayers={[
                {
                    id: "beats",
                    color: "#0af",
                    markers: [{ id: "beat-1", normalized: 0.5, label: "1" }],
                },
            ]}
        />,
    );
    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());
    mockAudio.dispatchEvent(new Event("loadedmetadata"));

    const player = container.querySelector<HTMLElement>(".wr-player");
    expect(player?.style.getPropertyValue("--wr-hover-text-color")).toBe("#f8fafc");
    expect(player?.style.getPropertyValue("--wr-hover-text-background")).toBe("rgba(0, 0, 0, 0.3)");
    expect(player?.style.getPropertyValue("--wr-hover-text-shadow")).toBe("none");
    expect(player?.style.getPropertyValue("--wr-marker-top")).toBe("18px");
    expect(player?.style.getPropertyValue("--wr-marker-label-color")).toBe("#00ffee");
    expect(player?.style.getPropertyValue("--wr-marker-label-shadow")).toBe("0 1px 2px #101010");
    expect(player?.style.getPropertyValue("--wr-locator-label-color")).toBe("#ffaa00");
    expect(player?.style.getPropertyValue("--wr-locator-label-shadow")).toBe("none");
    expect(player?.style.getPropertyValue("--wr-range-fill-color")).toBe("#ff00aa");
    expect(player?.style.getPropertyValue("--wr-range-fill-opacity")).toBe("25%");
    expect(player?.style.getPropertyValue("--wr-range-fill")).toBe("color-mix(in srgb, #ff00aa 25%, transparent)");
    expect(player?.style.getPropertyValue("--wr-range-handle")).toBe("#ff00aa");

    await waitFor(() => {
        const marker = container.querySelector<HTMLElement>(".wr-marker");
        expect(marker?.style.getPropertyValue("--wr-marker-color")).toBe("#ff00aa");
    });
});

test("defaults overlay text shadows off", () => {
    const { container } = render(
        <WaveformSpectrogramPlayer
            metadata={{ name: "empty.wav" }}
            overlayOptions={{}}
        />,
    );
    const player = container.querySelector<HTMLElement>(".wr-player");
    expect(player?.style.getPropertyValue("--wr-hover-text-shadow")).toBe("none");
    expect(player?.style.getPropertyValue("--wr-marker-label-shadow")).toBe("none");
    expect(player?.style.getPropertyValue("--wr-locator-label-shadow")).toBe("none");
});

test("renders marker layers in sync with viewport changes", async () => {
    const { container } = render(
        <WaveformSpectrogramPlayer
            source={new Blob(["data"], { type: "audio/wav" })}
            markerLayers={[
                {
                    id: "beats",
                    color: "#0af",
                    lane: "secondary",
                    markers: [
                        { id: "beat-1", normalized: 0.25, label: "1" },
                        { id: "beat-2", normalized: 0.75, label: "2" },
                    ],
                },
                {
                    id: "hidden",
                    visible: false,
                    markers: [{ id: "hidden-1", normalized: 0.5 }],
                },
            ]}
        />,
    );

    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());
    mockAudio.dispatchEvent(new Event("loadedmetadata"));

    await waitFor(() => {
        const marker = container.querySelector<HTMLElement>("[data-marker-id='beat-1']");
        expect(marker?.style.left).toBe("25%");
    });

    latestObserver?.onViewport?.({
        startSample: 200,
        endSample: 600,
        sampleRate: 100,
        totalSamples: 1000,
    });

    await waitFor(() => {
        const marker = container.querySelector<HTMLElement>("[data-marker-id='beat-1']");
        expect(marker?.style.left).toBe("12.5%");
    });
    expect(container.querySelector("[data-marker-id='beat-2']")).toBeNull();
    expect(container.querySelector("[data-layer-id='hidden']")).toBeNull();
    expect(screen.getAllByText("1").length).toBeGreaterThan(0);
});

test("passes marker snap options and updates snap markers from marker layers", async () => {
    const source = new Blob(["data"], { type: "audio/wav" });
    const { rerender } = render(
        <WaveformSpectrogramPlayer
            source={source}
            snapToMarkers={{ enabled: true, radiusPx: 9 }}
            markerLayers={[
                {
                    id: "beats",
                    markers: [
                        { id: "one", seconds: 1 },
                        { id: "half", normalized: 0.5 },
                    ],
                },
            ]}
        />,
    );

    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());
    expect(latestOptions).toMatchObject({
        snapToMarkers: { enabled: true, radiusPx: 9 },
        snapMarkers: [1],
    });

    mockAudio.dispatchEvent(new Event("loadedmetadata"));
    await waitFor(() => expect(setSnapMarkers).toHaveBeenCalledWith([1, 6.25]));

    rerender(
        <WaveformSpectrogramPlayer
            source={source}
            snapToMarkers={{ enabled: true, radiusPx: 9 }}
            markerLayers={[
                {
                    id: "beats",
                    markers: [{ id: "two", seconds: 2 }],
                },
            ]}
        />,
    );

    await waitFor(() => expect(setSnapMarkers).toHaveBeenCalledWith([2]));
});

test("drags markers through the marker move callback", async () => {
    const onMarkerMove = vi.fn();
    const { container } = render(
        <WaveformSpectrogramPlayer
            source={new Blob(["data"], { type: "audio/wav" })}
            markerLayers={[
                {
                    id: "beats",
                    markers: [{ id: "one", normalized: 0.25, label: "1" }],
                },
            ]}
            onMarkerMove={onMarkerMove}
        />,
    );

    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());
    mockAudio.dispatchEvent(new Event("loadedmetadata"));
    const seekBar = container.querySelector<HTMLElement>("#seek-bar");
    seekBar!.getBoundingClientRect = vi.fn(() => ({
        x: 0,
        y: 0,
        width: 1000,
        height: 200,
        top: 0,
        right: 1000,
        bottom: 200,
        left: 0,
        toJSON: () => ({}),
    }));

    await waitFor(() => expect(container.querySelector("[data-marker-id='one']")).not.toBeNull());
    const marker = container.querySelector<HTMLElement>("[data-marker-id='one']")!;
    fireEvent.pointerDown(marker, { button: 0, pointerId: 1, clientX: 250 });
    fireEvent.pointerMove(marker, { pointerId: 1, clientX: 500 });
    fireEvent.pointerUp(marker, { pointerId: 1, clientX: 500 });

    expect(onMarkerMove).toHaveBeenCalledWith("beats", "one", 6.5);
});

test("renders locators and exposes locator controls", async () => {
    const ref = createRef<WaveformSpectrogramPlayerHandle>();
    const onLocatorsChange = vi.fn();
    const { container } = render(
        <WaveformSpectrogramPlayer
            ref={ref}
            source={new Blob(["data"], { type: "audio/wav" })}
            locatorControls={{ enabled: true, color: "#fa0", top: 14 }}
            defaultLocators={{ leftSeconds: 2.5, rightSeconds: 7.5 }}
            onLocatorsChange={onLocatorsChange}
        />,
    );

    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());
    mockAudio.dispatchEvent(new Event("loadedmetadata"));

    await waitFor(() => {
        const left = container.querySelector<HTMLElement>(".wr-locator-left");
        const right = container.querySelector<HTMLElement>(".wr-locator-right");
        const locatorsLayer = container.querySelector<HTMLElement>(".wr-locators");
        expect(left?.style.left).toBe("20%");
        expect(right?.style.left).toBe("60%");
        expect(locatorsLayer?.style.getPropertyValue("--wr-locator-top")).toBe("14px");
    });
    const seekBar = container.querySelector<HTMLElement>("#seek-bar");
    seekBar!.getBoundingClientRect = vi.fn(() => ({
        x: 0,
        y: 0,
        width: 1000,
        height: 200,
        top: 0,
        right: 1000,
        bottom: 200,
        left: 0,
        toJSON: () => ({}),
    }));

    const leftLocator = container.querySelector<HTMLElement>(".wr-locator-left")!;
    fireEvent.pointerDown(leftLocator, { button: 0, pointerId: 2, clientX: 200 });
    fireEvent.pointerMove(leftLocator, { pointerId: 2, clientX: 300 });
    fireEvent.pointerUp(leftLocator, { pointerId: 2, clientX: 300 });
    expect(onLocatorsChange).toHaveBeenLastCalledWith({
        leftSeconds: 3.9,
        rightSeconds: 7.5,
    });

    ref.current?.setLocators(9, 3);
    await waitFor(() => {
        const left = container.querySelector<HTMLElement>(".wr-locator-left");
        const right = container.querySelector<HTMLElement>(".wr-locator-right");
        expect(left?.style.left).toBe("24%");
        expect(right?.style.left).toBe("72%");
    });
    expect(onLocatorsChange).toHaveBeenLastCalledWith({
        leftSeconds: 3,
        rightSeconds: 9,
    });

    ref.current?.goToLeftLocator();
    expect(mockAudio.currentTime).toBe(3);
    ref.current?.goToRightLocator();
    expect(mockAudio.currentTime).toBe(9);

    latestObserver?.onViewport?.({
        startSample: 200,
        endSample: 800,
        sampleRate: 100,
        totalSamples: 1250,
    });

    await waitFor(() => {
        const left = container.querySelector<HTMLElement>(".wr-locator-left");
        const right = container.querySelector<HTMLElement>(".wr-locator-right");
        expect(left?.style.left).toBe("16.666666666666664%");
        expect(right?.style.left).toBe("100%");
    });

    ref.current?.clearLocators();
    await waitFor(() => expect(container.querySelector(".wr-locators")).toBeNull());
    expect(onLocatorsChange).toHaveBeenLastCalledWith(null);
});

test("renders annotation lanes and clips them to the viewport", async () => {
    const { container } = render(
        <WaveformSpectrogramPlayer
            source={new Blob(["data"], { type: "audio/wav" })}
            annotationLanes={[
                {
                    id: "sections",
                    label: "Verse",
                    spans: [{ startSeconds: 0, endSeconds: 6.25 }],
                },
                {
                    id: "gain",
                    color: "#0af",
                    spans: [{ startSeconds: 6.25, endSeconds: 12.5 }],
                },
                {
                    id: "hidden",
                    visible: false,
                    spans: [{ startSeconds: 0, endSeconds: 12.5 }],
                },
            ]}
        />,
    );

    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());
    mockAudio.dispatchEvent(new Event("loadedmetadata"));

    latestObserver?.onViewport?.({
        startSample: 0,
        endSample: 1250,
        sampleRate: 100,
        totalSamples: 1250,
    });

    await waitFor(() => {
        const span = container.querySelector<HTMLElement>(
            "[data-lane-id='sections'] .wr-annotation-span",
        );
        expect(span?.style.left).toBe("0%");
        expect(span?.style.width).toBe("50%");
    });

    const player = container.querySelector<HTMLElement>(".wr-player");
    expect(player?.style.getPropertyValue("--wr-annotation-lanes")).toBe("2");
    expect(container.querySelector("[data-lane-id='hidden']")).toBeNull();
    expect(
        container.querySelector<HTMLElement>(
            "[data-lane-id='sections'] .wr-annotation-span",
        )?.title,
    ).toBe("Verse");

    // Zoom to the back half: the first lane's span falls outside the view, but
    // the lane keeps its row so the band's lanes stay vertically aligned.
    latestObserver?.onViewport?.({
        startSample: 625,
        endSample: 1250,
        sampleRate: 100,
        totalSamples: 1250,
    });

    await waitFor(() => {
        const span = container.querySelector<HTMLElement>(
            "[data-lane-id='gain'] .wr-annotation-span",
        );
        expect(span?.style.left).toBe("0%");
        expect(span?.style.width).toBe("100%");
    });
    expect(
        container.querySelector("[data-lane-id='sections'] .wr-annotation-span"),
    ).toBeNull();
    expect(container.querySelector("[data-lane-id='sections']")).not.toBeNull();
    expect(player?.style.getPropertyValue("--wr-annotation-lanes")).toBe("2");
});

test("omits the annotation band when no lanes are supplied", () => {
    const { container } = render(
        <WaveformSpectrogramPlayer metadata={{ name: "empty.wav" }} />,
    );

    const player = container.querySelector<HTMLElement>(".wr-player");
    expect(player?.style.getPropertyValue("--wr-annotation-lanes")).toBe("0");
    expect(player?.style.getPropertyValue("--wr-annotation-row-height")).toBe("");
    expect(container.querySelector(".wr-annotation-band")).toBeNull();
});

test("applies annotation row height, colour override, and labels", async () => {
    const { container } = render(
        <WaveformSpectrogramPlayer
            source={new Blob(["data"], { type: "audio/wav" })}
            annotationOptions={{ rowHeight: 14, showLabels: true, color: "#ff00aa" }}
            annotationLanes={[
                {
                    id: "sections",
                    label: "Chorus",
                    color: "#0af",
                    spans: [{ startNormalized: 0.5, endNormalized: 1 }],
                },
            ]}
        />,
    );

    await waitFor(() => expect(screen.getByText("fixture.wav")).not.toBeNull());
    mockAudio.dispatchEvent(new Event("loadedmetadata"));

    latestObserver?.onViewport?.({
        startSample: 0,
        endSample: 1250,
        sampleRate: 100,
        totalSamples: 1250,
    });

    await waitFor(() => {
        const span = container.querySelector<HTMLElement>(".wr-annotation-span");
        expect(span?.style.left).toBe("50%");
    });

    const player = container.querySelector<HTMLElement>(".wr-player");
    expect(player?.style.getPropertyValue("--wr-annotation-lanes")).toBe("1");
    expect(player?.style.getPropertyValue("--wr-annotation-row-height")).toBe("14px");
    // The option overrides the lane's own colour.
    expect(
        container.querySelector<HTMLElement>(".wr-annotation-span")?.style.background,
    ).toBe("rgb(255, 0, 170)");
    expect(screen.getByText("Chorus")).not.toBeNull();
});
