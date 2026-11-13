import { StrictMode, useCallback, useMemo, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
    WaveformSpectrogramPlayer,
    type SpectrogramColorMap,
    type SpectrogramOptions,
    type WaveformAnnotationLane,
    type WaveformAnnotationOptions,
    type WaveformAppearanceOptions,
    type WaveformDrawingMode,
    type WaveformLocators,
    type WaveformMarkerLayer,
    type WaveformOverlayOptions,
    type WaveformRangeSelection,
    type WaveformSection,
    type WaveformSpectrogramMetrics,
    type WaveformSpectrogramPlayerHandle,
    type WaveformSpectrogramReadyInfo,
    type WaveformTimelineOptions,
    type WaveformTimelineUnit,
} from "../../../src";
import "../../../src/styles/player.css";
import "./style.css";

import demoAudioUrl from "../../../src/internal/metadata/__fixtures__/mp3-cbr128-stereo-44100.mp3?url";

type StylePresetId = "default" | "studio" | "contrast";

type DemoStylePreset = {
    appearance?: WaveformAppearanceOptions;
    locatorColor: string;
    timelineBackgroundColor: string;
    timelineTextColor: string;
    hoverTextColor: string;
    hoverTextShadowColor: string;
    markerColor: string;
    markerLabelColor: string;
    markerLabelShadowColor: string;
    locatorLabelColor: string;
    locatorLabelShadowColor: string;
    rangeFillColor: string;
    rangeFillOpacity: number;
    rangeHandleColor: string;
};

const STYLE_PRESETS: Record<StylePresetId, DemoStylePreset> = {
    default: {
        locatorColor: "#f97316",
        timelineBackgroundColor: "#d6dae1",
        timelineTextColor: "#15171a",
        hoverTextColor: "#ffffff",
        hoverTextShadowColor: "#000000",
        markerColor: "#38bdf8",
        markerLabelColor: "#ffffff",
        markerLabelShadowColor: "#000000",
        locatorLabelColor: "#ffffff",
        locatorLabelShadowColor: "#000000",
        rangeFillColor: "#38bdf8",
        rangeFillOpacity: 0.22,
        rangeHandleColor: "#38bdf8",
    },
    studio: {
        appearance: {
            accentColor: "#38bdf8",
            textColor: "#101114",
            mutedTextColor: "#5b616e",
            faintTextColor: "#9aa1ae",
            borderColor: "#d7dbe3",
            backgroundColor: "#f0f2f5",
            playheadColor: "#38bdf8",
            rangeFillColor: "rgba(56, 189, 248, 0.16)",
            rangeHandleColor: "#38bdf8",
            spectrogramBackgroundColor: "#101114",
        },
        locatorColor: "#f97316",
        timelineBackgroundColor: "#d6dae1",
        timelineTextColor: "#15171a",
        hoverTextColor: "#ffffff",
        hoverTextShadowColor: "#000000",
        markerColor: "#38bdf8",
        markerLabelColor: "#ffffff",
        markerLabelShadowColor: "#000000",
        locatorLabelColor: "#ffffff",
        locatorLabelShadowColor: "#000000",
        rangeFillColor: "#38bdf8",
        rangeFillOpacity: 0.22,
        rangeHandleColor: "#38bdf8",
    },
    contrast: {
        appearance: {
            accentColor: "#007a78",
            textColor: "#f5f7fa",
            mutedTextColor: "#b7c0cc",
            faintTextColor: "#66717f",
            borderColor: "#4b5563",
            backgroundColor: "#1f2933",
            playheadColor: "#50e3c2",
            rangeFillColor: "rgba(80, 227, 194, 0.22)",
            rangeHandleColor: "#50e3c2",
            spectrogramBackgroundColor: "#05070a",
        },
        locatorColor: "#f97316",
        timelineBackgroundColor: "#28313d",
        timelineTextColor: "#f5f7fa",
        hoverTextColor: "#f5f7fa",
        hoverTextShadowColor: "#000000",
        markerColor: "#50e3c2",
        markerLabelColor: "#f5f7fa",
        markerLabelShadowColor: "#000000",
        locatorLabelColor: "#f5f7fa",
        locatorLabelShadowColor: "#000000",
        rangeFillColor: "#50e3c2",
        rangeFillOpacity: 0.24,
        rangeHandleColor: "#50e3c2",
    },
};
const DEFAULT_STYLE_PRESET_ID: StylePresetId = "studio";
const DEFAULT_STYLE_PRESET = STYLE_PRESETS[DEFAULT_STYLE_PRESET_ID];
const DEFAULT_RANGE = { startSeconds: 0.1, endSeconds: 0.35 };
const DEFAULT_LOCATORS = { leftSeconds: 0.15, rightSeconds: 0.45 };

function Demo() {
    const player = useRef<WaveformSpectrogramPlayerHandle>(null);
    const [file, setFile] = useState<File | null>(null);
    const [url, setUrl] = useState("");
    const [source, setSource] = useState<File | string | null>(demoAudioUrl);
    const [sourceLabel, setSourceLabel] = useState("Bundled MP3 fixture");
    const [rangeSelection, setRangeSelection] = useState(true);
    const [loopPlayback, setLoopPlayback] = useState(true);
    const [followPlayback, setFollowPlayback] = useState(true);
    const [snapToMarkers, setSnapToMarkers] = useState(true);
    const [locatorControls, setLocatorControls] = useState(true);
    const [locatorColor, setLocatorColor] = useState(DEFAULT_STYLE_PRESET.locatorColor);
    const [locatorLabelsVisible, setLocatorLabelsVisible] = useState(true);
    const [locatorTop, setLocatorTop] = useState(0);
    const [analysisCache, setAnalysisCache] = useState(true);
    const [markersVisible, setMarkersVisible] = useState(true);
    const [annotationsVisible, setAnnotationsVisible] = useState(true);
    const [annotationLabels, setAnnotationLabels] = useState(false);
    const [timelineUnit, setTimelineUnit] = useState<WaveformTimelineUnit>("seconds");
    const [timelineVisible, setTimelineVisible] = useState(true);
    const [timelineHeight, setTimelineHeight] = useState(30);
    const [timelineBackgroundColor, setTimelineBackgroundColor] = useState(
        DEFAULT_STYLE_PRESET.timelineBackgroundColor,
    );
    const [timelineTextColor, setTimelineTextColor] = useState(DEFAULT_STYLE_PRESET.timelineTextColor);
    const [hoverTextColor, setHoverTextColor] = useState(DEFAULT_STYLE_PRESET.hoverTextColor);
    const [hoverTextShadow, setHoverTextShadow] = useState(false);
    const [hoverTextShadowColor, setHoverTextShadowColor] = useState(DEFAULT_STYLE_PRESET.hoverTextShadowColor);
    const [markerTop, setMarkerTop] = useState(0);
    const [markerColor, setMarkerColor] = useState(DEFAULT_STYLE_PRESET.markerColor);
    const [markerLabelColor, setMarkerLabelColor] = useState(DEFAULT_STYLE_PRESET.markerLabelColor);
    const [markerLabelShadow, setMarkerLabelShadow] = useState(false);
    const [markerLabelShadowColor, setMarkerLabelShadowColor] = useState(
        DEFAULT_STYLE_PRESET.markerLabelShadowColor,
    );
    const [locatorLabelColor, setLocatorLabelColor] = useState(DEFAULT_STYLE_PRESET.locatorLabelColor);
    const [locatorLabelShadow, setLocatorLabelShadow] = useState(false);
    const [locatorLabelShadowColor, setLocatorLabelShadowColor] = useState(
        DEFAULT_STYLE_PRESET.locatorLabelShadowColor,
    );
    const [rangeFillColor, setRangeFillColor] = useState(DEFAULT_STYLE_PRESET.rangeFillColor);
    const [rangeFillOpacity, setRangeFillOpacity] = useState(DEFAULT_STYLE_PRESET.rangeFillOpacity);
    const [rangeHandleColor, setRangeHandleColor] = useState(DEFAULT_STYLE_PRESET.rangeHandleColor);
    const [waveformDrawingMode, setWaveformDrawingMode] = useState<WaveformDrawingMode>("solid");
    const [spectrogramColorMap, setSpectrogramColorMap] = useState<SpectrogramColorMap>("inferno");
    const [spectrogramContrast, setSpectrogramContrast] = useState(0.5);
    const [spectrogramRange, setSpectrogramRange] = useState(1);
    const [stylePreset, setStylePreset] = useState<StylePresetId>(DEFAULT_STYLE_PRESET_ID);
    const [ready, setReady] = useState<WaveformSpectrogramReadyInfo | null>(null);
    const [range, setRange] = useState<WaveformRangeSelection>(DEFAULT_RANGE);
    const [locators, setLocators] = useState<WaveformLocators>(DEFAULT_LOCATORS);
    const [markerPositions, setMarkerPositions] = useState<Record<string, number>>({});
    const [position, setPosition] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [metrics, setMetrics] = useState<WaveformSpectrogramMetrics | null>(null);
    const [error, setError] = useState<string | null>(null);

    const duration = ready?.duration ?? 0;
    const markerLayers = useMemo(
        () => makeMarkerLayers(duration, markersVisible, markerPositions),
        [duration, markersVisible, markerPositions],
    );
    const markerRows = useMemo(
        () => makeMarkerRows(markerLayers, duration, markerColor),
        [markerLayers, duration, markerColor],
    );
    const sections = useMemo(
        () => makeSections(),
        [],
    );
    const annotationLanes = useMemo(
        () => (annotationsVisible ? makeAnnotationLanes() : EMPTY_ANNOTATION_LANES),
        [annotationsVisible],
    );
    const annotationOptions = useMemo<WaveformAnnotationOptions>(
        () => ({ rowHeight: annotationLabels ? 14 : 8, showLabels: annotationLabels }),
        [annotationLabels],
    );
    const spectrogramOptions = useMemo<SpectrogramOptions>(
        () => ({
            colorMap: spectrogramColorMap,
            contrast: spectrogramContrast,
            range: spectrogramRange,
        }),
        [spectrogramColorMap, spectrogramContrast, spectrogramRange],
    );
    const timelineOptions = useMemo<WaveformTimelineOptions>(
        () => ({
            visible: timelineVisible,
            height: timelineHeight,
            backgroundColor: timelineBackgroundColor,
            textColor: timelineTextColor,
        }),
        [timelineVisible, timelineHeight, timelineBackgroundColor, timelineTextColor],
    );
    const overlayOptions = useMemo<WaveformOverlayOptions>(
        () => ({
            hoverTextColor,
            hoverTextShadow,
            hoverTextShadowColor,
            markerTop,
            markerColor,
            markerLabelColor,
            markerLabelShadow,
            markerLabelShadowColor,
            locatorLabelColor,
            locatorLabelShadow,
            locatorLabelShadowColor,
            rangeFillColor,
            rangeFillOpacity,
            rangeHandleColor,
        }),
        [
            hoverTextColor,
            hoverTextShadow,
            hoverTextShadowColor,
            markerTop,
            markerColor,
            markerLabelColor,
            markerLabelShadow,
            markerLabelShadowColor,
            locatorLabelColor,
            locatorLabelShadow,
            locatorLabelShadowColor,
            rangeFillColor,
            rangeFillOpacity,
            rangeHandleColor,
        ],
    );
    const metadata = useMemo(
        () => ({
            name: sourceLabel,
            sizeBytes: file?.size,
            mimeType: file?.type,
        }),
        [file?.size, file?.type, sourceLabel],
    );
    const followPlaybackOptions = useMemo(
        () => (followPlayback ? { enabled: true, edgeFraction: 0.18, resumeDelayMs: 250 } : false),
        [followPlayback],
    );
    const markerSnapOptions = useMemo(
        () => (snapToMarkers ? { enabled: true, radiusPx: 14 } : false),
        [snapToMarkers],
    );
    const locatorOptions = useMemo(
        () => (
            locatorControls
                ? { enabled: true, color: locatorColor, showLabels: locatorLabelsVisible, top: locatorTop }
                : false
        ),
        [locatorControls, locatorColor, locatorLabelsVisible, locatorTop],
    );
    const handleReady = useCallback((info: WaveformSpectrogramReadyInfo) => {
        setReady(info);
        setError(null);
    }, []);
    const handlePositionChange = useCallback((nextPosition: { seconds: number }) => {
        setPosition(nextPosition.seconds);
    }, []);
    const handleError = useCallback((nextError: { message: string }) => {
        setError(nextError.message);
    }, []);

    const loadFile = (nextFile: File | null) => {
        setFile(nextFile);
        setReady(null);
        setMetrics(null);
        setError(null);
        setRange(null);
        setLocators(null);
        if (nextFile) {
            setSource(nextFile);
            setSourceLabel(nextFile.name);
        }
    };

    const loadUrl = () => {
        const nextUrl = url.trim();
        setReady(null);
        setMetrics(null);
        setError(null);
        setRange(null);
        setLocators(null);
        if (nextUrl) {
            setSource(nextUrl);
            setSourceLabel(nextUrl);
        } else if (file) {
            setSource(file);
            setSourceLabel(file.name);
        }
    };

    const loadBundledDemo = () => {
        setReady(null);
        setMetrics(null);
        setError(null);
        setRange(null);
        setLocators(null);
        setSource(demoAudioUrl);
        setSourceLabel("Bundled MP3 fixture");
    };

    const setDemoRange = () => {
        if (!duration) return;
        const start = duration * 0.25;
        const end = duration * 0.55;
        player.current?.setRange(start, end);
    };

    const setCenteredRange = () => {
        if (!duration) return;
        player.current?.setRangeCenterSpan(duration * 0.5, Math.min(8, duration * 0.35));
    };

    const setDemoLocators = () => {
        if (!duration) return;
        const left = duration * 0.18;
        const right = duration * 0.82;
        player.current?.setLocators(left, right);
    };

    const handleMarkerMove = useCallback((layerId: string, markerId: string, seconds: number) => {
        setMarkerPositions((current) => ({
            ...current,
            [`${layerId}:${markerId}`]: seconds,
        }));
    }, []);

    const applyStylePreset = (presetId: StylePresetId) => {
        const preset = STYLE_PRESETS[presetId];
        setStylePreset(presetId);
        setLocatorColor(preset.locatorColor);
        setTimelineBackgroundColor(preset.timelineBackgroundColor);
        setTimelineTextColor(preset.timelineTextColor);
        setHoverTextColor(preset.hoverTextColor);
        setHoverTextShadowColor(preset.hoverTextShadowColor);
        setMarkerColor(preset.markerColor);
        setMarkerLabelColor(preset.markerLabelColor);
        setMarkerLabelShadowColor(preset.markerLabelShadowColor);
        setLocatorLabelColor(preset.locatorLabelColor);
        setLocatorLabelShadowColor(preset.locatorLabelShadowColor);
        setRangeFillColor(preset.rangeFillColor);
        setRangeFillOpacity(preset.rangeFillOpacity);
        setRangeHandleColor(preset.rangeHandleColor);
    };

    return (
        <main>
            <header className="demo-header">
                <div>
                    <h1>WaveformReact Demo</h1>
                    <p>{sourceLabel}</p>
                </div>
                <div className="status-pills" aria-label="Player status">
                    <span>{playing ? "Playing" : "Idle"}</span>
                    <span>{ready ? `${formatTime(ready.duration)} loaded` : "No decoded file"}</span>
                    <span>{error ? "Error" : "Ready"}</span>
                </div>
            </header>

            <section className="panel source-panel" aria-label="Audio source">
                <label className="file-picker">
                    <span>Audio file</span>
                    <input
                        type="file"
                        accept="audio/*"
                        onChange={(event) => loadFile(event.currentTarget.files?.[0] ?? null)}
                    />
                </label>
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        loadUrl();
                    }}
                >
                    <label>
                        <span>Audio URL</span>
                        <input
                            value={url}
                            placeholder="https://example.com/audio.wav"
                            onChange={(event) => setUrl(event.currentTarget.value)}
                        />
                    </label>
                    <button type="submit">Load URL</button>
                </form>
                <button type="button" onClick={loadBundledDemo}>
                    Load bundled demo
                </button>
            </section>

            <section className="control-grid" aria-label="Demo controls">
                <fieldset className="panel">
                    <legend>Behavior</legend>
                    <Toggle label="Range selection" checked={rangeSelection} onChange={setRangeSelection} />
                    <Toggle label="Loop range" checked={loopPlayback} onChange={setLoopPlayback} />
                    <Toggle label="Follow playhead" checked={followPlayback} onChange={setFollowPlayback} />
                    <Toggle label="Snap to markers" checked={snapToMarkers} onChange={setSnapToMarkers} />
                    <Toggle label="Analysis cache" checked={analysisCache} onChange={setAnalysisCache} />
                </fieldset>

                <fieldset className="panel">
                    <legend>Overlays</legend>
                    <Toggle label="Marker layers" checked={markersVisible} onChange={setMarkersVisible} />
                    <Toggle label="Locators" checked={locatorControls} onChange={setLocatorControls} />
                    <Toggle label="Annotation lanes" checked={annotationsVisible} onChange={setAnnotationsVisible} />
                    <Toggle
                        label="Annotation labels"
                        checked={annotationLabels}
                        onChange={setAnnotationLabels}
                    />
                    <div className="button-row">
                        <button type="button" onClick={setDemoLocators} disabled={!duration}>
                            Set locators
                        </button>
                        <button type="button" onClick={() => player.current?.clearLocators()} disabled={!duration}>
                            Clear
                        </button>
                    </div>
                    <div className="button-row">
                        <button type="button" onClick={() => player.current?.goToLeftLocator()} disabled={!locators}>
                            Go L
                        </button>
                        <button type="button" onClick={() => player.current?.goToRightLocator()} disabled={!locators}>
                            Go R
                        </button>
                    </div>
                </fieldset>

                <fieldset className="panel">
                    <legend>Imperative API</legend>
                    <div className="button-row">
                        <button type="button" onClick={() => void player.current?.play()} disabled={!duration}>
                            Play
                        </button>
                        <button type="button" onClick={() => player.current?.pause()} disabled={!duration}>
                            Pause
                        </button>
                        <button type="button" onClick={() => player.current?.seek(0)} disabled={!duration}>
                            Start
                        </button>
                    </div>
                    <div className="button-row">
                        <button type="button" onClick={() => player.current?.zoomIn()} disabled={!duration}>
                            Zoom in
                        </button>
                        <button type="button" onClick={() => player.current?.zoomOut()} disabled={!duration}>
                            Zoom out
                        </button>
                        <button type="button" onClick={() => player.current?.resetZoom()} disabled={!duration}>
                            Reset
                        </button>
                    </div>
                    <div className="button-row">
                        <button type="button" onClick={setDemoRange} disabled={!duration}>
                            Set range
                        </button>
                        <button type="button" onClick={setCenteredRange} disabled={!duration}>
                            Center span
                        </button>
                        <button type="button" onClick={() => player.current?.clearRange()} disabled={!duration}>
                            Clear
                        </button>
                    </div>
                </fieldset>

                <fieldset className="panel">
                    <legend>Waveform</legend>
                    <Toggle label="Timeline strip" checked={timelineVisible} onChange={setTimelineVisible} />
                    <label className="range-control">
                        <span>Timeline height {timelineHeight}px</span>
                        <input
                            type="range"
                            min="0"
                            max="72"
                            step="1"
                            value={timelineHeight}
                            disabled={!timelineVisible}
                            onChange={(event) => setTimelineHeight(Number(event.currentTarget.value))}
                        />
                    </label>
                    <div className="color-controls">
                        <label>
                            <span>Timeline fill</span>
                            <input
                                type="color"
                                value={timelineBackgroundColor}
                                disabled={!timelineVisible}
                                onChange={(event) => setTimelineBackgroundColor(event.currentTarget.value)}
                            />
                        </label>
                        <label>
                            <span>Text</span>
                            <input
                                type="color"
                                value={timelineTextColor}
                                disabled={!timelineVisible}
                                onChange={(event) => setTimelineTextColor(event.currentTarget.value)}
                            />
                        </label>
                    </div>
                    <div className="segmented">
                        {(["seconds", "samples", "percent"] as const).map((unit) => (
                            <button
                                key={unit}
                                type="button"
                                aria-pressed={timelineUnit === unit}
                                onClick={() => setTimelineUnit(unit)}
                            >
                                {unit}
                            </button>
                        ))}
                    </div>
                    <div className="segmented appearance-segmented">
                        {(["solid", "sections", "frequency"] as const).map((mode) => (
                            <button
                                key={mode}
                                type="button"
                                aria-pressed={waveformDrawingMode === mode}
                                onClick={() => setWaveformDrawingMode(mode)}
                            >
                                {mode}
                            </button>
                        ))}
                    </div>
                </fieldset>

                <fieldset className="panel">
                    <legend>Style</legend>
                    <div className="segmented">
                        {(["default", "studio", "contrast"] as const).map((preset) => (
                            <button
                                key={preset}
                                type="button"
                                aria-pressed={stylePreset === preset}
                                onClick={() => applyStylePreset(preset)}
                            >
                                {preset}
                            </button>
                        ))}
                    </div>
                    <Toggle label="Hover shadow" checked={hoverTextShadow} onChange={setHoverTextShadow} />
                    <Toggle label="Marker label shadow" checked={markerLabelShadow} onChange={setMarkerLabelShadow} />
                    <Toggle label="Locator label shadow" checked={locatorLabelShadow} onChange={setLocatorLabelShadow} />
                    <Toggle
                        label="Locator labels"
                        checked={locatorLabelsVisible}
                        onChange={setLocatorLabelsVisible}
                    />
                    <div className="color-controls">
                        <ColorInput label="Hover text" value={hoverTextColor} onChange={setHoverTextColor} />
                        <ColorInput
                            label="Hover shadow"
                            value={hoverTextShadowColor}
                            disabled={!hoverTextShadow}
                            onChange={setHoverTextShadowColor}
                        />
                        <ColorInput label="Marker" value={markerColor} onChange={setMarkerColor} />
                        <ColorInput label="Label text" value={markerLabelColor} onChange={setMarkerLabelColor} />
                        <ColorInput
                            label="Label shadow"
                            value={markerLabelShadowColor}
                            disabled={!markerLabelShadow}
                            onChange={setMarkerLabelShadowColor}
                        />
                        <ColorInput label="Locator label" value={locatorLabelColor} onChange={setLocatorLabelColor} />
                        <ColorInput
                            label="Locator shadow"
                            value={locatorLabelShadowColor}
                            disabled={!locatorLabelShadow}
                            onChange={setLocatorLabelShadowColor}
                        />
                        <ColorInput
                            label="Locator color"
                            value={locatorColor}
                            disabled={!locatorControls}
                            onChange={setLocatorColor}
                        />
                        <ColorInput label="Range fill" value={rangeFillColor} onChange={setRangeFillColor} />
                        <ColorInput label="Range handles" value={rangeHandleColor} onChange={setRangeHandleColor} />
                    </div>
                    <label className="range-control">
                        <span>Locator y offset {locatorTop}px</span>
                        <input
                            type="range"
                            min="0"
                            max="96"
                            step="1"
                            value={locatorTop}
                            disabled={!locatorControls}
                            onChange={(event) => setLocatorTop(Number(event.currentTarget.value))}
                        />
                    </label>
                    <label className="range-control">
                        <span>Marker y position {markerTop}px</span>
                        <input
                            type="range"
                            min="0"
                            max="96"
                            step="1"
                            value={markerTop}
                            onChange={(event) => setMarkerTop(Number(event.currentTarget.value))}
                        />
                    </label>
                    <label className="range-control">
                        <span>Range fill opacity {rangeFillOpacity.toFixed(2)}</span>
                        <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={rangeFillOpacity}
                            onChange={(event) => setRangeFillOpacity(Number(event.currentTarget.value))}
                        />
                    </label>
                </fieldset>

                <fieldset className="panel spectrogram-panel">
                    <legend>Spectrogram</legend>
                    <span>Color</span>
                    <div className="segmented">
                        {(["inferno", "magma", "viridis", "jet", "grayscale"] as const).map((colorMap) => (
                            <button
                                key={colorMap}
                                type="button"
                                aria-pressed={spectrogramColorMap === colorMap}
                                onClick={() => setSpectrogramColorMap(colorMap)}
                            >
                                {colorMap}
                            </button>
                        ))}
                    </div>
                    <label>
                        <span>Contrast {spectrogramContrast.toFixed(2)}</span>
                        <input
                            type="range"
                            min="0.05"
                            max="0.95"
                            step="0.01"
                            value={spectrogramContrast}
                            onChange={(event) => setSpectrogramContrast(Number(event.currentTarget.value))}
                        />
                    </label>
                    <label>
                        <span>Range {spectrogramRange.toFixed(2)}</span>
                        <input
                            type="range"
                            min="0.2"
                            max="3"
                            step="0.05"
                            value={spectrogramRange}
                            onChange={(event) => setSpectrogramRange(Number(event.currentTarget.value))}
                        />
                    </label>
                </fieldset>
            </section>

            <WaveformSpectrogramPlayer
                ref={player}
                source={source}
                metadata={metadata}
                rangeSelection={rangeSelection}
                loopPlayback={loopPlayback}
                timelineUnit={timelineUnit}
                timelineOptions={timelineOptions}
                overlayOptions={overlayOptions}
                waveformDrawingMode={waveformDrawingMode}
                sections={sections}
                spectrogramOptions={spectrogramOptions}
                followPlayback={followPlaybackOptions}
                snapToMarkers={markerSnapOptions}
                markerLayers={markerLayers}
                annotationLanes={annotationLanes}
                annotationOptions={annotationOptions}
                locatorControls={locatorOptions}
                defaultRange={DEFAULT_RANGE}
                defaultLocators={DEFAULT_LOCATORS}
                analysisCache={analysisCache}
                appearance={STYLE_PRESETS[stylePreset].appearance}
                onReady={handleReady}
                onPlaybackChange={setPlaying}
                onPositionChange={handlePositionChange}
                onRangeChange={setRange}
                onLocatorsChange={setLocators}
                onMarkerMove={handleMarkerMove}
                onMetricsChange={setMetrics}
                onError={handleError}
            />

            <section className="panel marker-list-panel" aria-label="Markers">
                <div className="panel-title-row">
                    <h2>Markers</h2>
                    <span>{markerRows.length}</span>
                </div>
                {markerRows.length > 0 ? (
                    <div className="marker-table-wrap">
                        <table className="marker-table">
                            <thead>
                                <tr>
                                    <th>Label</th>
                                    <th>Time</th>
                                    <th>Position</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {markerRows.map((marker) => (
                                    <tr key={`${marker.layerId}:${marker.id}`}>
                                        <td>
                                            <span
                                                className="marker-swatch"
                                                style={{ background: marker.color }}
                                                aria-hidden="true"
                                            />
                                            {marker.label}
                                        </td>
                                        <td>{marker.seconds === null ? "-" : formatTime(marker.seconds)}</td>
                                        <td>{marker.position}</td>
                                        <td>
                                            <button
                                                type="button"
                                                disabled={marker.seconds === null}
                                                onClick={() => {
                                                    if (marker.seconds !== null) player.current?.seek(marker.seconds);
                                                }}
                                            >
                                                Seek
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <p className="empty-panel">No visible markers</p>
                )}
            </section>

            <section className="event-grid" aria-label="Player events">
                <Output label="Position" value={formatTime(position)} />
                <Output label="Range" value={formatRange(range)} />
                <Output label="Locators" value={formatLocators(locators)} />
                <Output label="Peak" value={formatDb(metrics?.samplePeak)} />
                <Output label="RMS" value={formatDb(metrics?.rms)} />
                <Output label="LUFS" value={formatNumber(metrics?.integrated, " LUFS")} />
                <Output label="Channels" value={formatNumber(ready?.channels)} />
                <Output label="Sample rate" value={ready?.sampleRate ? `${ready.sampleRate} Hz` : "-"} />
            </section>

            {error ? <div className="error-banner">{error}</div> : null}
        </main>
    );
}

function Toggle({
    label,
    checked,
    onChange,
}: {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}) {
    return (
        <label className="toggle">
            <input
                type="checkbox"
                checked={checked}
                onChange={(event) => onChange(event.currentTarget.checked)}
            />
            <span>{label}</span>
        </label>
    );
}

function ColorInput({
    label,
    value,
    disabled = false,
    onChange,
}: {
    label: string;
    value: string;
    disabled?: boolean;
    onChange: (value: string) => void;
}) {
    return (
        <label>
            <span>{label}</span>
            <input
                type="color"
                value={value}
                disabled={disabled}
                onChange={(event) => onChange(event.currentTarget.value)}
            />
        </label>
    );
}

function Output({ label, value }: { label: string; value: string }) {
    return (
        <div className="output">
            <span>{label}</span>
            <strong>{value}</strong>
        </div>
    );
}

type MarkerRow = {
    id: string;
    layerId: string;
    label: string;
    color: string;
    seconds: number | null;
    position: string;
};

function makeMarkerRows(
    layers: WaveformMarkerLayer[],
    duration: number,
    colorOverride?: string,
): MarkerRow[] {
    return layers.flatMap((layer) => {
        if (layer.visible === false) return [];
        const layerColor = colorOverride ?? layer.color ?? "#38bdf8";
        return layer.markers.map((marker): MarkerRow => {
            const seconds =
                typeof marker.seconds === "number"
                    ? marker.seconds
                    : typeof marker.normalized === "number" && duration > 0
                        ? marker.normalized * duration
                        : null;
            return {
                id: String(marker.id),
                layerId: layer.id,
                label: marker.label ?? String(marker.id),
                color: colorOverride ?? marker.color ?? layerColor,
                seconds,
                position: typeof marker.normalized === "number"
                    ? `${(marker.normalized * 100).toFixed(1)}%`
                    : seconds === null || duration <= 0
                        ? "-"
                        : `${(seconds / duration * 100).toFixed(1)}%`,
            };
        });
    });
}

function makeMarkerLayers(
    duration: number,
    visible: boolean,
    markerPositions: Record<string, number>,
): WaveformMarkerLayer[] {
    const fallbackDuration = duration > 0 ? duration : 4;
    return [
        {
            id: "beats",
            color: "#009ddc",
            lane: "primary",
            visible,
            markers: Array.from({ length: 8 }, (_, index) => ({
                id: `beat-${index + 1}`,
                seconds: markerPositions[`beats:beat-${index + 1}`] ?? Math.min(fallbackDuration, 0.5 + index * 0.5),
                label: String(index + 1),
            })),
        },
        {
            id: "sections",
            color: "#f97316",
            lane: "secondary",
            visible,
            opacity: 0.9,
            markers: [
                markerFromPosition("sections", "intro", "Intro", 0.12, duration, markerPositions),
                markerFromPosition("sections", "hit", "Hit", 0.5, duration, markerPositions, {
                    color: "#38bdf8",
                    lane: "tertiary",
                }),
                markerFromPosition("sections", "tail", "Tail", 0.82, duration, markerPositions),
            ],
        },
    ];
}

function markerFromPosition(
    layerId: string,
    markerId: string,
    label: string,
    normalized: number,
    duration: number,
    markerPositions: Record<string, number>,
    extras: Pick<WaveformMarkerLayer["markers"][number], "color" | "lane"> = {},
): WaveformMarkerLayer["markers"][number] {
    const seconds = markerPositions[`${layerId}:${markerId}`];
    if (typeof seconds === "number") {
        return { id: markerId, seconds, label, ...extras };
    }
    if (duration > 0) {
        return { id: markerId, seconds: normalized * duration, label, ...extras };
    }
    return { id: markerId, normalized, label, ...extras };
}

function makeSections(): WaveformSection[] {
    return [
        {
            id: "intro-section",
            startNormalized: 0,
            endNormalized: 0.28,
            color: "#007a78",
            label: "Intro",
        },
        {
            id: "body-section",
            startNormalized: 0.28,
            endNormalized: 0.68,
            color: "#38bdf8",
            label: "Body",
        },
        {
            id: "tail-section",
            startNormalized: 0.68,
            endNormalized: 1,
            color: "#f97316",
            label: "Tail",
        },
    ];
}

const EMPTY_ANNOTATION_LANES: WaveformAnnotationLane[] = [];

function makeAnnotationLanes(): WaveformAnnotationLane[] {
    return [
        {
            id: "drums",
            label: "Drums",
            color: "#38bdf8",
            spans: [{ startNormalized: 0.05, endNormalized: 1 }],
        },
        {
            id: "vocals",
            label: "Vocals",
            color: "#f97316",
            spans: [
                { startNormalized: 0.12, endNormalized: 0.34 },
                { startNormalized: 0.55, endNormalized: 0.82 },
            ],
        },
        {
            // An envelope shades the lane's spans, here fading a pad in and out.
            id: "pad",
            label: "Pad",
            color: "#a855f7",
            spans: [{ startNormalized: 0, endNormalized: 1 }],
            envelope: [
                { normalized: 0, value: 0 },
                { normalized: 0.3, value: 1 },
                { normalized: 0.7, value: 1 },
                { normalized: 1, value: 0 },
            ],
        },
    ];
}

function formatTime(seconds: number | undefined): string {
    if (typeof seconds !== "number" || !Number.isFinite(seconds)) return "-";
    const minutes = Math.floor(seconds / 60);
    const wholeSeconds = Math.floor(seconds % 60);
    const millis = Math.floor((seconds % 1) * 1000);
    return `${minutes}:${String(wholeSeconds).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

function formatRange(range: WaveformRangeSelection): string {
    if (!range) return "-";
    return `${formatTime(range.startSeconds)} - ${formatTime(range.endSeconds)}`;
}

function formatLocators(locators: WaveformLocators): string {
    if (!locators) return "-";
    return `${formatTime(locators.leftSeconds)} / ${formatTime(locators.rightSeconds)}`;
}

function formatDb(value: number | undefined): string {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "-";
    return `${(20 * Math.log10(value)).toFixed(1)} dB`;
}

function formatNumber(value: number | undefined, suffix = ""): string {
    if (typeof value !== "number" || !Number.isFinite(value)) return "-";
    return `${value.toFixed(1)}${suffix}`;
}

const rootElement = document.getElementById("root") as HTMLElement & { __waveformDemoRoot?: Root };
const root = rootElement.__waveformDemoRoot ?? createRoot(rootElement);
rootElement.__waveformDemoRoot = root;

root.render(
    <StrictMode>
        <Demo />
    </StrictMode>,
);
