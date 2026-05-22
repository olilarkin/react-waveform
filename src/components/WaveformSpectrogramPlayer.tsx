import {
    default as React,
    forwardRef,
    useEffect,
    useImperativeHandle,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
} from "react";
import { createPlayer, type Player } from "../internal/player";
import {
    loadAudioSource,
    type AudioSourceInput,
    type AudioSourceMetadata,
} from "../internal/source-loader";
import { formatTime } from "../internal/time-display";
import type { LiveMetrics } from "../internal/metrics";
import {
    normalizeAnalysisCacheOptions,
    type AnalysisCacheOptions,
} from "../internal/analysis-cache";
import type {
    WaveformColorMode,
    WaveformSectionRange,
} from "../internal/analysis/waveform-peaks";
import type { SpectrogramRenderOptions } from "../internal/analysis/spectrogram";
import {
    fullViewport,
    viewportSpan,
    type TimelineViewport,
} from "../internal/viewport";

export type { AudioSourceInput, AudioSourceMetadata };
export type { LiveMetrics as WaveformSpectrogramMetrics };

export type WaveformSpectrogramReadyInfo = {
    duration: number;
    channels?: number;
    sampleRate?: number;
    name?: string;
    sizeBytes: number;
    mimeType?: string;
};

export type WaveformSpectrogramPosition = {
    seconds: number;
    samplePeak?: number;
    rms?: number;
};

export type WaveformSpectrogramRegion = {
    startSeconds: number;
    endSeconds: number;
} | null;

export type WaveformRangeSelection = WaveformSpectrogramRegion;

export type WaveformSpectrogramError = {
    kind: "unsupported" | "decode-failed" | "playback-unsupported" | "load-failed";
    message: string;
};

export type WaveformSpectrogramViewMode = "waveform" | "spectrum" | "both";
export type WaveformDrawingMode = WaveformColorMode;
export type SpectrogramColorMap = NonNullable<SpectrogramRenderOptions["colorMap"]>;
export type SpectrogramOptions = SpectrogramRenderOptions;

export type WaveformMarkerLane = "primary" | "secondary" | "tertiary";

export type WaveformMarker = {
    id: string | number;
    seconds?: number;
    normalized?: number;
    label?: string;
    color?: string;
    lane?: WaveformMarkerLane;
};

export type WaveformMarkerLayer = {
    id: string;
    markers: WaveformMarker[];
    visible?: boolean;
    color?: string;
    lane?: WaveformMarkerLane;
    opacity?: number;
};

export type WaveformSection = WaveformSectionRange & {
    label?: string;
};

export type WaveformPlayheadFollowOptions = {
    enabled?: boolean;
    edgeFraction?: number;
    resumeDelayMs?: number;
};

export type WaveformMarkerSnapOptions = {
    enabled?: boolean;
    radiusPx?: number;
};

export type WaveformLocators = {
    leftSeconds: number;
    rightSeconds: number;
} | null;

export type WaveformLocatorOptions = {
    enabled?: boolean;
    color?: string;
    showLabels?: boolean;
};

export type WaveformAppearanceOptions = {
    accentColor?: string;
    textColor?: string;
    mutedTextColor?: string;
    faintTextColor?: string;
    borderColor?: string;
    backgroundColor?: string;
    playheadColor?: string;
    rangeFillColor?: string;
    rangeHandleColor?: string;
    spectrogramBackgroundColor?: string;
};

export type WaveformSpectrogramPlayerHandle = {
    play(): Promise<void>;
    pause(): void;
    seek(seconds: number): void;
    zoomIn(): void;
    zoomOut(): void;
    resetZoom(): void;
    setLocators(leftSeconds: number, rightSeconds: number): void;
    clearLocators(): void;
    goToLeftLocator(): void;
    goToRightLocator(): void;
    setRange(startSeconds: number, endSeconds: number): void;
    setRangeNormalized(start: number, end: number): void;
    setRangeCenterSpan(centerSeconds: number, spanSeconds: number): void;
    clearRange(): void;
    setLoopRegion(startSeconds: number, endSeconds: number): void;
    clearLoopRegion(): void;
};

export type WaveformSpectrogramPlayerProps = {
    source?: AudioSourceInput | null;
    metadata?: AudioSourceMetadata;
    rangeSelection?: boolean;
    loopPlayback?: boolean;
    loopSelection?: boolean;
    defaultViewMode?: WaveformSpectrogramViewMode;
    waveformDrawingMode?: WaveformDrawingMode;
    sections?: WaveformSection[];
    spectrogramOptions?: SpectrogramOptions;
    autoPlay?: boolean;
    analysisCache?: AnalysisCacheOptions;
    followPlayback?: boolean | WaveformPlayheadFollowOptions;
    markerLayers?: WaveformMarkerLayer[];
    snapToMarkers?: boolean | WaveformMarkerSnapOptions;
    range?: WaveformRangeSelection;
    defaultRange?: WaveformRangeSelection;
    locators?: WaveformLocators;
    defaultLocators?: WaveformLocators;
    locatorControls?: boolean | WaveformLocatorOptions;
    appearance?: WaveformAppearanceOptions;
    className?: string;
    style?: CSSProperties;
    onReady?(info: WaveformSpectrogramReadyInfo): void;
    onPlaybackChange?(playing: boolean): void;
    onPositionChange?(position: WaveformSpectrogramPosition): void;
    onRangeChange?(range: WaveformRangeSelection): void;
    onRegionChange?(region: WaveformSpectrogramRegion): void;
    onLocatorsChange?(locators: WaveformLocators): void;
    onMetricsChange?(metrics: LiveMetrics): void;
    onError?(error: WaveformSpectrogramError): void;
};

type ReadyPartial = Omit<WaveformSpectrogramReadyInfo, "duration">;
const EMPTY_SECTIONS: WaveformSection[] = [];

export const WaveformSpectrogramPlayer = forwardRef<
    WaveformSpectrogramPlayerHandle,
    WaveformSpectrogramPlayerProps
>(function WaveformSpectrogramPlayer(
    {
        source,
        metadata,
        rangeSelection,
        loopPlayback,
        loopSelection,
        defaultViewMode = "both",
        waveformDrawingMode = "solid",
        sections = EMPTY_SECTIONS,
        spectrogramOptions,
        autoPlay = false,
        analysisCache = true,
        followPlayback = false,
        markerLayers = [],
        snapToMarkers = false,
        range,
        defaultRange = null,
        locators,
        defaultLocators = null,
        locatorControls = false,
        appearance,
        className,
        style,
        onReady,
        onPlaybackChange,
        onPositionChange,
        onRangeChange,
        onRegionChange,
        onLocatorsChange,
        onMetricsChange,
        onError,
    },
    ref,
) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const buttonRef = useRef<HTMLButtonElement | null>(null);
    const seekBarRef = useRef<HTMLDivElement | null>(null);
    const positionRef = useRef<HTMLSpanElement | null>(null);
    const durationRef = useRef<HTMLSpanElement | null>(null);
    const spectrogramWrapRef = useRef<HTMLDivElement | null>(null);
    const playerRef = useRef<Player | null>(null);
    const readyBaseRef = useRef<ReadyPartial | null>(null);
    const decoderInfoRef = useRef<{ channels?: number; sampleRate?: number }>({});
    const activeRangeRef = useRef<WaveformRangeSelection>(defaultRange);
    const appliedRangeKeyRef = useRef<string>("unapplied");

    const [loading, setLoading] = useState(false);
    const [playing, setPlaying] = useState(false);
    const [position, setPosition] = useState(0);
    const [duration, setDuration] = useState(0);
    const [error, setError] = useState<WaveformSpectrogramError | null>(null);
    const [loadedName, setLoadedName] = useState<string | undefined>(metadata?.name);
    const [viewMode, setViewMode] = useState<WaveformSpectrogramViewMode>(defaultViewMode);
    const [analysisReady, setAnalysisReady] = useState(false);
    const [viewport, setViewport] = useState<TimelineViewport | null>(null);
    const [sampleRate, setSampleRate] = useState(1);
    const [internalRange, setInternalRange] = useState<WaveformRangeSelection>(defaultRange);
    const [internalLocators, setInternalLocators] = useState<WaveformLocators>(defaultLocators);
    const activeRange = range === undefined ? internalRange : range;
    const activeLocators = locators === undefined ? internalLocators : locators;
    const locatorOptions = normalizeLocatorOptions(locatorControls);
    const effectiveRangeSelection = rangeSelection ?? loopSelection ?? false;
    const effectiveLoopPlayback = loopPlayback ?? loopSelection ?? false;
    const snapMarkerSeconds = useMemo(
        () => markerLayerSeconds(markerLayers, duration),
        [markerLayers, duration],
    );

    const commitRange = (nextRange: WaveformRangeSelection) => {
        appliedRangeKeyRef.current = rangeKey(nextRange);
        if (range === undefined) setInternalRange(nextRange);
        onRangeChange?.(nextRange);
        onRegionChange?.(nextRange);
    };

    const applyRange = (nextRange: NonNullable<WaveformRangeSelection>) => {
        if (playerRef.current) {
            playerRef.current.loopRegion.setRegion(nextRange.startSeconds, nextRange.endSeconds);
        } else {
            commitRange(nextRange);
        }
    };

    const currentDuration = () => {
        const d = playerRef.current?.audio.duration ?? duration;
        return Number.isFinite(d) && d > 0 ? d : null;
    };

    activeRangeRef.current = activeRange;

    const commitLocators = (nextLocators: WaveformLocators) => {
        if (locators === undefined) setInternalLocators(nextLocators);
        onLocatorsChange?.(nextLocators);
    };

    useImperativeHandle(ref, () => ({
        play: () => playerRef.current?.audio.play() ?? Promise.resolve(),
        pause: () => playerRef.current?.audio.pause(),
        seek: (seconds) => {
            if (playerRef.current) playerRef.current.audio.currentTime = seconds;
        },
        zoomIn: () => {
            playerRef.current?.zoomIn();
        },
        zoomOut: () => {
            playerRef.current?.zoomOut();
        },
        resetZoom: () => {
            playerRef.current?.resetZoom();
        },
        setLocators: (leftSeconds, rightSeconds) => {
            commitLocators(normalizeLocators(leftSeconds, rightSeconds));
        },
        clearLocators: () => {
            commitLocators(null);
        },
        goToLeftLocator: () => {
            if (playerRef.current && activeLocators) {
                playerRef.current.audio.currentTime = activeLocators.leftSeconds;
            }
        },
        goToRightLocator: () => {
            if (playerRef.current && activeLocators) {
                playerRef.current.audio.currentTime = activeLocators.rightSeconds;
            }
        },
        setRange: (startSeconds, endSeconds) => {
            applyRange(normalizeRange(startSeconds, endSeconds));
        },
        setRangeNormalized: (start, end) => {
            const d = currentDuration();
            if (d === null) return;
            applyRange(normalizeRange(clamp01(start) * d, clamp01(end) * d));
        },
        setRangeCenterSpan: (centerSeconds, spanSeconds) => {
            const d = currentDuration();
            if (d === null) return;
            applyRange(normalizeRangeCenterSpan(centerSeconds, spanSeconds, d));
        },
        clearRange: () => {
            if (playerRef.current) {
                playerRef.current.loopRegion.clearRegion();
            } else {
                commitRange(null);
            }
        },
        setLoopRegion: (startSeconds, endSeconds) => {
            applyRange(normalizeRange(startSeconds, endSeconds));
        },
        clearLoopRegion: () => {
            if (playerRef.current) {
                playerRef.current.loopRegion.clearRegion();
            } else {
                commitRange(null);
            }
        },
    }), [
        activeLocators,
        duration,
        locators,
        onLocatorsChange,
        onRangeChange,
        onRegionChange,
        range,
    ]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.code !== "Space" && event.key !== " ") return;
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            if (isTextEditingTarget(event.target)) return;

            const player = playerRef.current;
            if (!player) return;
            event.preventDefault();
            if (player.audio.paused) {
                void player.audio.play();
            } else {
                player.audio.pause();
            }
        };

        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    useEffect(() => {
        if (!source) {
            destroyPlayer(playerRef);
            setLoading(false);
            setPlaying(false);
            setPosition(0);
            setDuration(0);
            setLoadedName(metadata?.name);
            setError(null);
            setAnalysisReady(false);
            setViewport(null);
            setSampleRate(1);
            appliedRangeKeyRef.current = "unapplied";
            return;
        }

        const button = buttonRef.current;
        const seekBar = seekBarRef.current;
        const positionEl = positionRef.current;
        const durationEl = durationRef.current;
        const spectrogramWrap = spectrogramWrapRef.current;
        if (!button || !seekBar || !positionEl || !durationEl || !spectrogramWrap) return;

        const abort = new AbortController();
        let cancelled = false;
        destroyPlayer(playerRef);
        setLoading(true);
        setPlaying(false);
        setPosition(0);
        setDuration(0);
        setError(null);
        setAnalysisReady(false);
        setViewport(null);
        setSampleRate(1);
        appliedRangeKeyRef.current = "unapplied";
        setLoadedName(metadata?.name);
        readyBaseRef.current = null;
        decoderInfoRef.current = {};

        void (async () => {
            try {
                const loaded = await loadAudioSource(source, metadata, abort.signal);
                if (cancelled) return;
                setLoadedName(loaded.name);
                readyBaseRef.current = {
                    name: loaded.name,
                    sizeBytes: loaded.sizeBytes,
                    mimeType: loaded.mimeType,
                };

                const player = await createPlayer(
                    loaded.source,
                    loaded.store,
                    loaded.chunkBus,
                    { request: () => undefined },
                    loaded.format,
                    button,
                    seekBar,
                    positionEl,
                    durationEl,
                    spectrogramWrap,
                    null,
                    false,
                    {
                        onPlayback: (nextPlaying) => {
                            setPlaying(nextPlaying);
                            onPlaybackChange?.(nextPlaying);
                        },
                        onPosition: (seconds, samples) => {
                            setPosition(seconds);
                            onPositionChange?.({
                                seconds,
                                samplePeak: samples?.samplePeak,
                                rms: samples?.rms,
                            });
                        },
                        onLiveMetrics: (metrics) => {
                            onMetricsChange?.(metrics);
                        },
                        onDecoderInfo: (channels, sampleRate) => {
                            decoderInfoRef.current = { channels, sampleRate };
                            if (typeof sampleRate === "number" && sampleRate > 0) {
                                setSampleRate(sampleRate);
                            }
                        },
                        onRegionPreview: (startSeconds, endSeconds) => {
                            onRegionChange?.({ startSeconds, endSeconds });
                        },
                        onRegion: (startSeconds, endSeconds) => {
                            commitRange({ startSeconds, endSeconds });
                        },
                        onRegionCleared: () => {
                            commitRange(null);
                        },
                        onViewport: (nextViewport) => {
                            setViewport(nextViewport);
                        },
                        onDecodeError: (kind, message) => {
                            reportError({ kind, message: message ?? defaultErrorMessage(kind) });
                        },
                        onAnalysisDone: () => {
                            setAnalysisReady(true);
                        },
                    },
                    {
                        rangeSelection: effectiveRangeSelection,
                        loopPlayback: effectiveLoopPlayback,
                        followPlayback,
                        snapToMarkers,
                        snapMarkers: snapMarkerSeconds,
                        waveformColorMode: waveformDrawingMode,
                        waveformSections: sections,
                        spectrogramOptions,
                        analysisCache: {
                            config: normalizeAnalysisCacheOptions(analysisCache),
                            keyInput: {
                                name: loaded.name,
                                sizeBytes: loaded.sizeBytes,
                                mimeType: loaded.mimeType,
                                durationSeconds: null,
                            },
                        },
                    },
                );
                if (cancelled) {
                    player.destroy();
                    return;
                }
                playerRef.current = player;

                const handleReady = () => {
                    const audioDuration = player.audio.duration;
                    if (Number.isFinite(audioDuration) && audioDuration > 0) {
                        setDuration(audioDuration);
                        const base = readyBaseRef.current;
                        if (base) {
                            onReady?.({
                                ...base,
                                ...decoderInfoRef.current,
                                duration: audioDuration,
                            });
                        }
                    }
                };
                player.audio.addEventListener("loadedmetadata", handleReady);
                if (player.audio.readyState >= 1) handleReady();

                setLoading(false);
                if (autoPlay) void player.audio.play();
            } catch (err) {
                if (cancelled || abort.signal.aborted) return;
                reportError({
                    kind: "load-failed",
                    message: err instanceof Error ? err.message : String(err),
                });
            }
        })();

        function reportError(nextError: WaveformSpectrogramError): void {
            setLoading(false);
            setError(nextError);
            onError?.(nextError);
        }

        return () => {
            cancelled = true;
            abort.abort();
            destroyPlayer(playerRef);
        };
    }, [
        source,
        metadata,
        effectiveRangeSelection,
        effectiveLoopPlayback,
        autoPlay,
        analysisCache,
        followPlayback,
        snapToMarkers,
        onReady,
        onPlaybackChange,
        onPositionChange,
        onRangeChange,
        onRegionChange,
        onMetricsChange,
        onError,
    ]);

    useEffect(() => {
        const player = playerRef.current;
        if (!player) return;
        if (!Number.isFinite(player.audio.duration) || player.audio.duration <= 0) return;
        const nextRange = activeRangeRef.current;
        const nextKey = rangeKey(nextRange);
        if (appliedRangeKeyRef.current === nextKey) return;
        if (nextRange) {
            player.loopRegion.setRegion(nextRange.startSeconds, nextRange.endSeconds, false);
        } else {
            player.loopRegion.clearRegion(false);
        }
        appliedRangeKeyRef.current = nextKey;
    }, [activeRange, duration]);

    useEffect(() => {
        playerRef.current?.setSnapMarkers(snapMarkerSeconds);
    }, [snapMarkerSeconds]);

    useEffect(() => {
        playerRef.current?.setWaveformColorMode(waveformDrawingMode);
    }, [waveformDrawingMode]);

    useEffect(() => {
        playerRef.current?.setWaveformSections(sections);
    }, [sections]);

    useEffect(() => {
        playerRef.current?.setSpectrogramOptions(spectrogramOptions ?? {});
    }, [spectrogramOptions]);

    const rootClassName = ["wr-player", className].filter(Boolean).join(" ");
    const title = loadedName ?? "Audio";
    const renderedMarkerLayers = useMemo(
        () => mapMarkerLayers(markerLayers, duration, sampleRate, viewport),
        [markerLayers, duration, sampleRate, viewport],
    );
    const renderedLocators = useMemo(
        () => mapLocators(activeLocators, duration, sampleRate, viewport),
        [activeLocators, duration, sampleRate, viewport],
    );
    const appearanceStyle = useMemo(() => appearanceToStyle(appearance), [appearance]);
    const rootStyle = useMemo(
        () => (appearanceStyle ? { ...appearanceStyle, ...style } : style),
        [appearanceStyle, style],
    );

    return (
        <div ref={rootRef} className={rootClassName} style={rootStyle} data-loading={loading || undefined}>
            {error ? (
                <div className="wr-error" role="alert">
                    <div className="wr-error-title">This file can't be played</div>
                    <div className="wr-error-detail">{error.message}</div>
                </div>
            ) : null}
            <header id="top" className="wr-top" hidden={!!error}>
                <button
                    ref={buttonRef}
                    id="play-pause"
                    type="button"
                    disabled={!source || loading}
                    aria-label={playing ? "Pause" : "Play"}
                >
                    <svg className="ic ic-play" viewBox="0 0 12 12" width="14" height="14" aria-hidden="true">
                        <path d="M3 2 L10 6 L3 10 Z" fill="currentColor" />
                    </svg>
                    <svg className="ic ic-pause" viewBox="0 0 12 12" width="14" height="14" aria-hidden="true">
                        <rect x="3" y="2" width="2.5" height="8" fill="currentColor" />
                        <rect x="6.5" y="2" width="2.5" height="8" fill="currentColor" />
                    </svg>
                </button>
                <div className="wr-info">
                    <div className="wr-info-primary">
                    <span className="wr-meta-part wr-filename" title={title}>{title}</span>
                    </div>
                    <div className="wr-info-secondary">
                        <div className="wr-info-secondary-meta">
                            <span className="wr-meta-part">{metadata?.mimeType ?? ""}</span>
                        </div>
                        <div className="wr-time-display">
                            <span ref={positionRef} id="position">{formatTime(position)}</span>
                            {" / "}
                            <span ref={durationRef} id="duration">{formatTime(duration)}</span>
                        </div>
                    </div>
                </div>
                <div className="wr-view-mode" role="group" aria-label="Display mode">
                    <button
                        type="button"
                        aria-pressed={viewMode === "waveform"}
                        onClick={() => setViewMode("waveform")}
                    >
                        Waveform
                    </button>
                    <button
                        type="button"
                        aria-pressed={viewMode === "spectrum"}
                        onClick={() => setViewMode("spectrum")}
                    >
                        Spectrum
                    </button>
                    <button
                        type="button"
                        aria-pressed={viewMode === "both"}
                        onClick={() => setViewMode("both")}
                    >
                        Both
                    </button>
                </div>
            </header>
            <div
                ref={seekBarRef}
                id="seek-bar"
                className="wr-seek-bar"
                data-view-mode={viewMode}
                data-visuals-ready={analysisReady || undefined}
                hidden={!!error}
            >
                <div className="wr-visual-loading" hidden={!source || analysisReady}>
                    <div className="wr-spinner" aria-hidden="true" />
                    <span>Analyzing audio</span>
                </div>
                <canvas id="waveform" />
                <div ref={spectrogramWrapRef} id="spectrogram-wrap">
                    <canvas id="spectrogram" />
                </div>
                <div id="playhead" />
                {locatorOptions.enabled && renderedLocators ? (
                    <div
                        className="wr-locators"
                        aria-hidden="true"
                        style={{
                            "--wr-locator-color": locatorOptions.color,
                        } as CSSProperties}
                    >
                        <div
                            className="wr-locator wr-locator-left"
                            style={{ left: `${renderedLocators.leftProgress * 100}%` }}
                        >
                            {locatorOptions.showLabels ? (
                                <span className="wr-locator-label">L</span>
                            ) : null}
                        </div>
                        <div
                            className="wr-locator wr-locator-right"
                            style={{ left: `${renderedLocators.rightProgress * 100}%` }}
                        >
                            {locatorOptions.showLabels ? (
                                <span className="wr-locator-label">R</span>
                            ) : null}
                        </div>
                    </div>
                ) : null}
                {renderedMarkerLayers.length > 0 ? (
                    <div className="wr-marker-layers" aria-hidden="true">
                        {renderedMarkerLayers.map((layer) => (
                            <div
                                key={layer.id}
                                className="wr-marker-layer"
                                data-layer-id={layer.id}
                                style={{
                                    "--wr-marker-color": layer.color,
                                    "--wr-marker-opacity": layer.opacity,
                                } as CSSProperties}
                            >
                                {layer.markers.map((marker) => (
                                    <div
                                        key={marker.id}
                                        className="wr-marker"
                                        data-marker-id={marker.id}
                                        data-lane={marker.lane}
                                        title={marker.label}
                                        style={{
                                            left: `${marker.progress * 100}%`,
                                            "--wr-marker-color": marker.color,
                                        } as CSSProperties}
                                    >
                                        {marker.label ? (
                                            <span className="wr-marker-label">{marker.label}</span>
                                        ) : null}
                                    </div>
                                ))}
                            </div>
                        ))}
                    </div>
                ) : null}
                <div id="loop-region" hidden />
                <div id="stats-sample" hidden>
                    <span className="stat-time" id="s-time">00:00.000</span>
                    <span className="stat"><span className="k">pk</span><span className="v" id="s-peak">-</span></span>
                    <span className="stat"><span className="k">RMS</span><span className="v" id="s-rms">-</span></span>
                </div>
                <div id="loop-region-stats" hidden>
                    <span id="loop-start-time">00:00.000</span>
                    <span className="loop-sep">-</span>
                    <span id="loop-end-time">00:00.000</span>
                </div>
            </div>
            <footer id="stats" className="wr-stats" hidden={!!error}>
                <span className="stat"><span className="k" title="Sample peak">SP</span><span className="v" id="m-samplepeak">-</span></span>
                <span className="sep" aria-hidden="true">.</span>
                <span className="stat"><span className="k" title="True peak">TP</span><span className="v" id="m-truepeak">-</span></span>
                <span className="sep" aria-hidden="true">.</span>
                <span className="stat"><span className="k" title="Root mean square">RMS</span><span className="v" id="m-rms">-</span></span>
                <span className="sep" aria-hidden="true">.</span>
                <span className="stat"><span className="k" title="Integrated loudness">LUFS</span><span className="v" id="m-i">-</span></span>
            </footer>
        </div>
    );
});

type RenderedMarkerLayer = {
    id: string;
    color: string;
    opacity: number;
    markers: RenderedMarker[];
};

type RenderedMarker = {
    id: string;
    progress: number;
    label?: string;
    color: string;
    lane: WaveformMarkerLane;
};

type RenderedLocators = {
    leftProgress: number;
    rightProgress: number;
};

type NormalizedLocatorOptions = {
    enabled: boolean;
    color: string;
    showLabels: boolean;
};

function normalizeLocatorOptions(
    options: boolean | WaveformLocatorOptions | undefined,
): NormalizedLocatorOptions {
    if (options === true) {
        return {
            enabled: true,
            color: "var(--wr-accent)",
            showLabels: true,
        };
    }
    if (typeof options === "object" && options !== null) {
        return {
            enabled: options.enabled !== false,
            color: options.color ?? "var(--wr-accent)",
            showLabels: options.showLabels !== false,
        };
    }
    return {
        enabled: false,
        color: "var(--wr-accent)",
        showLabels: true,
    };
}

function appearanceToStyle(
    appearance: WaveformAppearanceOptions | undefined,
): CSSProperties | undefined {
    if (!appearance) return undefined;
    const vars: Record<string, string> = {};
    setCssVar(vars, "--wr-color-accent", appearance.accentColor);
    setCssVar(vars, "--wr-color-text", appearance.textColor);
    setCssVar(vars, "--wr-color-text-muted", appearance.mutedTextColor);
    setCssVar(vars, "--wr-color-text-faint", appearance.faintTextColor);
    setCssVar(vars, "--wr-color-border", appearance.borderColor);
    setCssVar(vars, "--wr-color-background", appearance.backgroundColor);
    setCssVar(vars, "--wr-playhead-color", appearance.playheadColor);
    setCssVar(vars, "--wr-range-fill", appearance.rangeFillColor);
    setCssVar(vars, "--wr-range-handle", appearance.rangeHandleColor);
    setCssVar(vars, "--wr-spectrogram-background", appearance.spectrogramBackgroundColor);
    return Object.keys(vars).length > 0 ? vars as CSSProperties : undefined;
}

function setCssVar(vars: Record<string, string>, name: string, value: string | undefined): void {
    if (typeof value === "string" && value.length > 0) vars[name] = value;
}

function normalizeLocators(
    leftSeconds: number,
    rightSeconds: number,
): NonNullable<WaveformLocators> {
    const left = Number.isFinite(leftSeconds) ? Math.max(0, leftSeconds) : 0;
    const right = Number.isFinite(rightSeconds) ? Math.max(0, rightSeconds) : 0;
    return left <= right
        ? { leftSeconds: left, rightSeconds: right }
        : { leftSeconds: right, rightSeconds: left };
}

function normalizeRange(
    startSeconds: number,
    endSeconds: number,
): NonNullable<WaveformRangeSelection> {
    const start = Number.isFinite(startSeconds) ? Math.max(0, startSeconds) : 0;
    const end = Number.isFinite(endSeconds) ? Math.max(0, endSeconds) : 0;
    return start <= end
        ? { startSeconds: start, endSeconds: end }
        : { startSeconds: end, endSeconds: start };
}

function normalizeRangeCenterSpan(
    centerSeconds: number,
    spanSeconds: number,
    duration: number,
): NonNullable<WaveformRangeSelection> {
    const span = clamp(Number.isFinite(spanSeconds) ? spanSeconds : 0, 0, duration);
    const center = Number.isFinite(centerSeconds) ? centerSeconds : 0;
    const start = clamp(center - span / 2, 0, duration - span);
    return normalizeRange(start, start + span);
}

function clamp01(value: number): number {
    return clamp(Number.isFinite(value) ? value : 0, 0, 1);
}

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

function rangeKey(range: WaveformRangeSelection): string {
    return range ? `${range.startSeconds}:${range.endSeconds}` : "null";
}

function mapLocators(
    locators: WaveformLocators,
    duration: number,
    sampleRate: number,
    viewport: TimelineViewport | null,
): RenderedLocators | null {
    if (!locators) return null;
    if (!viewport && Number.isFinite(duration) && duration > 0) {
        const leftProgress = Math.max(0, locators.leftSeconds) / duration;
        const rightProgress = Math.max(0, locators.rightSeconds) / duration;
        if (rightProgress < 0 || leftProgress > 1) return null;
        return {
            leftProgress: Math.max(0, Math.min(1, leftProgress)),
            rightProgress: Math.max(0, Math.min(1, rightProgress)),
        };
    }
    const activeViewport =
        viewport ??
        (Number.isFinite(duration) && duration > 0
            ? fullViewport(sampleRate, Math.max(1, Math.round(duration * sampleRate)))
            : null);
    if (!activeViewport) return null;
    const span = viewportSpan(activeViewport);
    const leftSample = Math.max(0, locators.leftSeconds) * activeViewport.sampleRate;
    const rightSample = Math.max(0, locators.rightSeconds) * activeViewport.sampleRate;
    const leftProgress = (leftSample - activeViewport.startSample) / span;
    const rightProgress = (rightSample - activeViewport.startSample) / span;
    if (rightProgress < 0 || leftProgress > 1) return null;
    return {
        leftProgress: Math.max(0, Math.min(1, leftProgress)),
        rightProgress: Math.max(0, Math.min(1, rightProgress)),
    };
}

function mapMarkerLayers(
    layers: WaveformMarkerLayer[],
    duration: number,
    sampleRate: number,
    viewport: TimelineViewport | null,
): RenderedMarkerLayer[] {
    if (!Array.isArray(layers) || layers.length === 0) return [];
    const activeViewport =
        viewport ??
        (Number.isFinite(duration) && duration > 0
            ? fullViewport(sampleRate, Math.max(1, Math.round(duration * sampleRate)))
            : null);
    if (!activeViewport) return [];
    const span = viewportSpan(activeViewport);

    return layers.flatMap((layer) => {
        if (layer.visible === false) return [];
        const layerColor = layer.color ?? "var(--wr-accent)";
        const lane = layer.lane ?? "primary";
        const markers = layer.markers.flatMap((marker): RenderedMarker[] => {
            const sample = markerSample(marker, duration, activeViewport);
            if (sample === null) return [];
            const progress = (sample - activeViewport.startSample) / span;
            if (progress < 0 || progress > 1) return [];
            return [{
                id: String(marker.id),
                progress,
                label: marker.label,
                color: marker.color ?? layerColor,
                lane: marker.lane ?? lane,
            }];
        });
        if (markers.length === 0) return [];
        return [{
            id: layer.id,
            color: layerColor,
            opacity: typeof layer.opacity === "number" ? layer.opacity : 1,
            markers,
        }];
    });
}

function markerSample(
    marker: WaveformMarker,
    duration: number,
    viewport: TimelineViewport,
): number | null {
    if (typeof marker.seconds === "number" && Number.isFinite(marker.seconds)) {
        return Math.max(0, marker.seconds) * viewport.sampleRate;
    }
    if (
        typeof marker.normalized === "number" &&
        Number.isFinite(marker.normalized) &&
        ((Number.isFinite(duration) && duration > 0) || viewport.totalSamples > 0)
    ) {
        return Math.max(0, Math.min(1, marker.normalized)) * viewport.totalSamples;
    }
    return null;
}

function markerLayerSeconds(
    layers: WaveformMarkerLayer[],
    duration: number,
): number[] {
    if (!Array.isArray(layers) || layers.length === 0) return [];
    return layers.flatMap((layer) => {
        if (layer.visible === false) return [];
        return layer.markers.flatMap((marker): number[] => {
            if (typeof marker.seconds === "number" && Number.isFinite(marker.seconds)) {
                return [Math.max(0, marker.seconds)];
            }
            if (
                typeof marker.normalized === "number" &&
                Number.isFinite(marker.normalized) &&
                Number.isFinite(duration) &&
                duration > 0
            ) {
                return [Math.max(0, Math.min(1, marker.normalized)) * duration];
            }
            return [];
        });
    });
}

function destroyPlayer(ref: { current: Player | null }): void {
    if (!ref.current) return;
    ref.current.destroy();
    ref.current = null;
}

function defaultErrorMessage(kind: WaveformSpectrogramError["kind"]): string {
    if (kind === "unsupported") return "The file format is not supported.";
    if (kind === "playback-unsupported") return "Playback is not supported in this browser.";
    if (kind === "load-failed") return "The audio source could not be loaded.";
    return "The audio file could not be decoded.";
}

function isTextEditingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName.toLowerCase();
    if (tag === "textarea" || tag === "select") return true;
    if (tag !== "input") return false;
    const input = target as HTMLInputElement;
    const type = input.type.toLowerCase();
    return ![
        "button",
        "checkbox",
        "color",
        "file",
        "image",
        "radio",
        "range",
        "reset",
        "submit",
    ].includes(type);
}
