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
import {
    mapAnnotationLanes,
    type AnnotationEnvelopePointInput,
    type AnnotationLaneInput,
    type AnnotationSpanInput,
} from "../internal/annotations";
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
export type WaveformTimelineUnit = "percent" | "samples" | "seconds";

export type WaveformTimelineOptions = {
    visible?: boolean;
    height?: number | string;
    backgroundColor?: string;
    textColor?: string;
    borderColor?: string;
};

export type WaveformOverlayOptions = {
    hoverTextColor?: string;
    hoverTextBackgroundColor?: string;
    hoverTextShadow?: boolean;
    hoverTextShadowColor?: string;
    markerTop?: number | string;
    markerColor?: string;
    markerLabelColor?: string;
    markerLabelShadow?: boolean;
    markerLabelShadowColor?: string;
    locatorLabelColor?: string;
    locatorLabelShadow?: boolean;
    locatorLabelShadowColor?: string;
    rangeFillColor?: string;
    rangeFillOpacity?: number;
    rangeHandleColor?: string;
};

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

/** A time span in an annotation lane; bounds may be given in seconds or normalized. */
export type WaveformAnnotationSpan = AnnotationSpanInput;

/**
 * A point in a lane's opacity envelope. `value` is the opacity in [0,1] at that
 * time; the lane's spans are shaded by interpolating between points.
 */
export type WaveformAnnotationEnvelopePoint = AnnotationEnvelopePointInput;

/** One row of the annotation band. */
export type WaveformAnnotationLane = AnnotationLaneInput;

export type WaveformAnnotationOptions = {
    rowHeight?: number | string;
    color?: string;
    showLabels?: boolean;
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
    top?: number | string;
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
    timelineUnit?: WaveformTimelineUnit;
    timelineOptions?: WaveformTimelineOptions;
    overlayOptions?: WaveformOverlayOptions;
    waveformDrawingMode?: WaveformDrawingMode;
    sections?: WaveformSection[];
    spectrogramOptions?: SpectrogramOptions;
    autoPlay?: boolean;
    analysisCache?: AnalysisCacheOptions;
    followPlayback?: boolean | WaveformPlayheadFollowOptions;
    markerLayers?: WaveformMarkerLayer[];
    annotationLanes?: WaveformAnnotationLane[];
    annotationOptions?: WaveformAnnotationOptions;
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
    onMarkerMove?(layerId: string, markerId: string, seconds: number): void;
    onMetricsChange?(metrics: LiveMetrics): void;
    onError?(error: WaveformSpectrogramError): void;
};

type ReadyPartial = Omit<WaveformSpectrogramReadyInfo, "duration">;
const EMPTY_SECTIONS: WaveformSection[] = [];
const EMPTY_ANNOTATION_LANES: WaveformAnnotationLane[] = [];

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
        timelineUnit = "seconds",
        timelineOptions,
        overlayOptions,
        waveformDrawingMode = "solid",
        sections = EMPTY_SECTIONS,
        spectrogramOptions,
        autoPlay = false,
        analysisCache = true,
        followPlayback = false,
        markerLayers = [],
        annotationLanes = EMPTY_ANNOTATION_LANES,
        annotationOptions,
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
        onMarkerMove,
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
    const overlayDragRef = useRef<OverlayDragState | null>(null);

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

    const secondsAtClientX = (clientX: number): number | null => {
        const seekBar = seekBarRef.current;
        if (!seekBar || !Number.isFinite(duration) || duration <= 0) return null;
        const rect = seekBar.getBoundingClientRect();
        if (rect.width <= 0) return null;
        const progress = clamp((clientX - rect.left) / rect.width, 0, 1);
        const activeViewport =
            viewport ??
            fullViewport(sampleRate, Math.max(1, Math.round(duration * sampleRate)));
        const sample = activeViewport.startSample + progress * viewportSpan(activeViewport);
        return clamp(sample / activeViewport.sampleRate, 0, duration);
    };

    const beginOverlayDrag = (
        event: React.PointerEvent<HTMLElement>,
        nextDrag: OverlayDragState,
    ) => {
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        overlayDragRef.current = nextDrag;
    };

    const dragOverlay = (event: React.PointerEvent<HTMLElement>) => {
        const drag = overlayDragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        event.preventDefault();
        event.stopPropagation();
        const seconds = secondsAtClientX(event.clientX);
        if (seconds === null) return;
        if (drag.kind === "locator") {
            if (!activeLocators) return;
            commitLocators(
                drag.side === "left"
                    ? { leftSeconds: Math.min(seconds, activeLocators.rightSeconds), rightSeconds: activeLocators.rightSeconds }
                    : { leftSeconds: activeLocators.leftSeconds, rightSeconds: Math.max(seconds, activeLocators.leftSeconds) },
            );
        } else {
            onMarkerMove?.(drag.layerId, drag.markerId, seconds);
        }
    };

    const endOverlayDrag = (event: React.PointerEvent<HTMLElement>) => {
        const drag = overlayDragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
        }
        overlayDragRef.current = null;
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
        () => mapMarkerLayers(markerLayers, duration, sampleRate, viewport, overlayOptions?.markerColor),
        [markerLayers, duration, sampleRate, viewport, overlayOptions?.markerColor],
    );
    const renderedAnnotationLanes = useMemo(
        () => mapAnnotationLanes(annotationLanes, duration, sampleRate, viewport, annotationOptions?.color),
        [annotationLanes, duration, sampleRate, viewport, annotationOptions?.color],
    );
    const timelineTicks = useMemo(
        () => makeTimelineTicks(timelineUnit, duration, sampleRate, viewport),
        [timelineUnit, duration, sampleRate, viewport],
    );
    const renderedLocators = useMemo(
        () => mapLocators(activeLocators, duration, sampleRate, viewport),
        [activeLocators, duration, sampleRate, viewport],
    );
    const timelineStyle = useMemo(() => timelineOptionsToStyle(timelineOptions), [timelineOptions]);
    const timelineVisible = timelineOptions?.visible !== false;
    const overlayStyle = useMemo(() => overlayOptionsToStyle(overlayOptions), [overlayOptions]);
    const appearanceStyle = useMemo(() => appearanceToStyle(appearance), [appearance]);
    // The lane count drives the band's height, and the waveform's height is
    // derived from it, so it has to live on the root rather than on the band.
    const annotationStyle = useMemo(
        () => annotationOptionsToStyle(annotationOptions, renderedAnnotationLanes.length),
        [annotationOptions, renderedAnnotationLanes.length],
    );
    const rootStyle = useMemo(
        () => ({
            ...appearanceStyle,
            ...style,
            ...timelineStyle,
            ...overlayStyle,
            ...annotationStyle,
        }) as CSSProperties,
        [appearanceStyle, style, timelineStyle, overlayStyle, annotationStyle],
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
                {renderedAnnotationLanes.length > 0 ? (
                    <div className="wr-annotation-band" aria-hidden="true">
                        {renderedAnnotationLanes.map((lane) => (
                            <div
                                key={lane.id}
                                className="wr-annotation-lane"
                                data-lane-id={lane.id}
                            >
                                {lane.spans.map((span) => (
                                    <div
                                        key={span.key}
                                        className="wr-annotation-span"
                                        title={lane.label}
                                        style={{
                                            left: `${span.startProgress * 100}%`,
                                            width: `${(span.endProgress - span.startProgress) * 100}%`,
                                            background: span.background,
                                        }}
                                    >
                                        {annotationOptions?.showLabels && lane.label ? (
                                            <span className="wr-annotation-label">{lane.label}</span>
                                        ) : null}
                                    </div>
                                ))}
                            </div>
                        ))}
                    </div>
                ) : null}
                {timelineVisible ? (
                    <div className="wr-timeline-strip" aria-hidden="true">
                        <div className="wr-timeline-axis">
                            {timelineTicks.map((tick) => (
                                <div
                                    key={`${tick.progress}:${tick.label}`}
                                    className="wr-timeline-tick"
                                    data-major={tick.major || undefined}
                                    style={{ left: `${tick.progress * 100}%` }}
                                >
                                    <span>{tick.label}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                ) : null}
                <div id="playhead" />
                {locatorOptions.enabled && renderedLocators ? (
                    <div
                        className="wr-locators"
                        aria-hidden="true"
                        style={{
                            "--wr-locator-color": locatorOptions.color,
                            "--wr-locator-top": locatorOptions.top,
                        } as CSSProperties}
                    >
                        <div
                            className="wr-locator wr-locator-left"
                            style={{ left: `${renderedLocators.leftProgress * 100}%` }}
                            onPointerDownCapture={(event) => beginOverlayDrag(event, {
                                kind: "locator",
                                side: "left",
                                pointerId: event.pointerId,
                            })}
                            onPointerMove={dragOverlay}
                            onPointerUp={endOverlayDrag}
                            onPointerCancel={endOverlayDrag}
                        >
                            {locatorOptions.showLabels ? (
                                <span className="wr-locator-label">L</span>
                            ) : null}
                        </div>
                        <div
                            className="wr-locator wr-locator-right"
                            style={{ left: `${renderedLocators.rightProgress * 100}%` }}
                            onPointerDownCapture={(event) => beginOverlayDrag(event, {
                                kind: "locator",
                                side: "right",
                                pointerId: event.pointerId,
                            })}
                            onPointerMove={dragOverlay}
                            onPointerUp={endOverlayDrag}
                            onPointerCancel={endOverlayDrag}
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
                                        data-draggable={onMarkerMove ? true : undefined}
                                        style={{
                                            left: `${marker.progress * 100}%`,
                                            "--wr-marker-color": marker.color,
                                        } as CSSProperties}
                                        onPointerDownCapture={onMarkerMove ? (event) => beginOverlayDrag(event, {
                                            kind: "marker",
                                            layerId: layer.id,
                                            markerId: marker.id,
                                            pointerId: event.pointerId,
                                        }) : undefined}
                                        onPointerMove={onMarkerMove ? dragOverlay : undefined}
                                        onPointerUp={onMarkerMove ? endOverlayDrag : undefined}
                                        onPointerCancel={onMarkerMove ? endOverlayDrag : undefined}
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

type OverlayDragState =
    | { kind: "locator"; side: "left" | "right"; pointerId: number }
    | { kind: "marker"; layerId: string; markerId: string; pointerId: number };

type TimelineTick = {
    progress: number;
    label: string;
    major: boolean;
};

type NormalizedLocatorOptions = {
    enabled: boolean;
    color: string;
    showLabels: boolean;
    top: string;
};

function normalizeLocatorOptions(
    options: boolean | WaveformLocatorOptions | undefined,
): NormalizedLocatorOptions {
    if (options === true) {
        return {
            enabled: true,
            color: "var(--wr-accent)",
            showLabels: true,
            top: "0px",
        };
    }
    if (typeof options === "object" && options !== null) {
        return {
            enabled: options.enabled !== false,
            color: options.color ?? "var(--wr-accent)",
            showLabels: options.showLabels !== false,
            top: cssLength(options.top) ?? "0px",
        };
    }
    return {
        enabled: false,
        color: "var(--wr-accent)",
        showLabels: true,
        top: "0px",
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

function timelineOptionsToStyle(
    options: WaveformTimelineOptions | undefined,
): CSSProperties | undefined {
    if (!options) return undefined;
    const vars: Record<string, string> = {};
    if (options.visible === false) vars["--wr-timeline-height"] = "0px";
    if (options.visible !== false) setCssLengthVar(vars, "--wr-timeline-height", options.height);
    setCssVar(vars, "--wr-timeline-background", options.backgroundColor);
    setCssVar(vars, "--wr-timeline-color", options.textColor);
    setCssVar(vars, "--wr-timeline-border", options.borderColor);
    return Object.keys(vars).length > 0 ? vars as CSSProperties : undefined;
}

function annotationOptionsToStyle(
    options: WaveformAnnotationOptions | undefined,
    laneCount: number,
): CSSProperties {
    const vars: Record<string, string> = {
        // Resolves the band's height, and is subtracted from the waveform's, so
        // a count of 0 leaves the layout exactly as it was without annotations.
        "--wr-annotation-lanes": String(laneCount),
    };
    setCssLengthVar(vars, "--wr-annotation-row-height", options?.rowHeight);
    return vars as CSSProperties;
}

function overlayOptionsToStyle(
    options: WaveformOverlayOptions | undefined,
): CSSProperties | undefined {
    if (!options) return undefined;
    const vars: Record<string, string> = {};
    setCssVar(vars, "--wr-hover-text-color", options.hoverTextColor);
    setCssVar(vars, "--wr-hover-text-background", options.hoverTextBackgroundColor);
    setCssShadowVar(vars, "--wr-hover-text-shadow", options.hoverTextShadow, options.hoverTextShadowColor);
    setCssLengthVar(vars, "--wr-marker-top", options.markerTop);
    setCssVar(vars, "--wr-marker-label-color", options.markerLabelColor);
    setCssShadowVar(vars, "--wr-marker-label-shadow", options.markerLabelShadow, options.markerLabelShadowColor);
    setCssVar(vars, "--wr-locator-label-color", options.locatorLabelColor);
    setCssShadowVar(vars, "--wr-locator-label-shadow", options.locatorLabelShadow, options.locatorLabelShadowColor);
    const rangeFillOpacity = cssPercentage(options.rangeFillOpacity);
    setCssVar(vars, "--wr-range-fill-color", options.rangeFillColor);
    if (rangeFillOpacity) vars["--wr-range-fill-opacity"] = rangeFillOpacity;
    if (options.rangeFillColor || rangeFillOpacity) {
        vars["--wr-range-fill"] =
            `color-mix(in srgb, ${options.rangeFillColor ?? "var(--wr-accent)"} ${rangeFillOpacity ?? "22%"}, transparent)`;
    }
    setCssVar(vars, "--wr-range-handle", options.rangeHandleColor);
    return Object.keys(vars).length > 0 ? vars as CSSProperties : undefined;
}

function setCssVar(vars: Record<string, string>, name: string, value: string | undefined): void {
    if (typeof value === "string" && value.length > 0) vars[name] = value;
}

function setCssShadowVar(
    vars: Record<string, string>,
    name: string,
    enabled: boolean | undefined,
    color: string | undefined,
): void {
    if (enabled !== true) {
        vars[name] = "none";
    } else if (typeof color === "string" && color.length > 0) {
        vars[name] = `0 1px 2px ${color}`;
    } else {
        vars[name] = "0 1px 2px #000";
    }
}

function setCssLengthVar(
    vars: Record<string, string>,
    name: string,
    value: number | string | undefined,
): void {
    const length = cssLength(value);
    if (length) vars[name] = length;
}

function cssLength(value: number | string | undefined): string | undefined {
    if (typeof value === "number" && Number.isFinite(value)) {
        return `${Math.max(0, value)}px`;
    } else if (typeof value === "string" && value.length > 0) {
        return value;
    }
    return undefined;
}

function cssPercentage(
    value: number | undefined,
): string | undefined {
    if (typeof value === "number" && Number.isFinite(value)) {
        return `${clamp(value, 0, 1) * 100}%`;
    }
    return undefined;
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
    markerColorOverride?: string,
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
        const layerColor = markerColorOverride ?? layer.color ?? "var(--wr-accent)";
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
                color: markerColorOverride ?? marker.color ?? layerColor,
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

function makeTimelineTicks(
    unit: WaveformTimelineUnit,
    duration: number,
    sampleRate: number,
    viewport: TimelineViewport | null,
): TimelineTick[] {
    if (!Number.isFinite(duration) || duration <= 0) return [];
    const activeViewport =
        viewport ??
        fullViewport(
            sampleRate > 0 ? sampleRate : 1,
            Math.max(1, Math.round(duration * Math.max(1, sampleRate))),
        );
    const spanSamples = viewportSpan(activeViewport);
    if (spanSamples <= 0 || activeViewport.totalSamples <= 0) return [];
    const startSeconds = activeViewport.startSample / activeViewport.sampleRate;
    const endSeconds = activeViewport.endSample / activeViewport.sampleRate;
    const visibleSeconds = Math.max(0.001, endSeconds - startSeconds);
    const maxTicks = 8;

    if (unit === "samples") {
        const stepSamples = niceStep(spanSamples / maxTicks);
        const first = Math.ceil(activeViewport.startSample / stepSamples) * stepSamples;
        const ticks: TimelineTick[] = [];
        for (let sample = first; sample <= activeViewport.endSample; sample += stepSamples) {
            ticks.push({
                progress: (sample - activeViewport.startSample) / spanSamples,
                label: formatSampleTick(sample),
                major: true,
            });
        }
        return ticks.filter((tick) => tick.progress >= 0 && tick.progress <= 1);
    }

    if (unit === "percent") {
        const startPercent = activeViewport.startSample / activeViewport.totalSamples * 100;
        const endPercent = activeViewport.endSample / activeViewport.totalSamples * 100;
        const stepPercent = niceStep((endPercent - startPercent) / maxTicks);
        const first = Math.ceil(startPercent / stepPercent) * stepPercent;
        const ticks: TimelineTick[] = [];
        for (let percent = first; percent <= endPercent; percent += stepPercent) {
            const sample = percent / 100 * activeViewport.totalSamples;
            ticks.push({
                progress: (sample - activeViewport.startSample) / spanSamples,
                label: `${formatTickNumber(percent)}%`,
                major: true,
            });
        }
        return ticks.filter((tick) => tick.progress >= 0 && tick.progress <= 1);
    }

    const stepSeconds = niceStep(visibleSeconds / maxTicks);
    const first = Math.ceil(startSeconds / stepSeconds) * stepSeconds;
    const ticks: TimelineTick[] = [];
    for (let seconds = first; seconds <= endSeconds; seconds += stepSeconds) {
        const sample = seconds * activeViewport.sampleRate;
        ticks.push({
            progress: (sample - activeViewport.startSample) / spanSamples,
            label: formatTimelineSeconds(seconds),
            major: true,
        });
    }
    return ticks.filter((tick) => tick.progress >= 0 && tick.progress <= 1);
}

function niceStep(rawStep: number): number {
    if (!Number.isFinite(rawStep) || rawStep <= 0) return 1;
    const exponent = Math.floor(Math.log10(rawStep));
    const base = 10 ** exponent;
    const fraction = rawStep / base;
    if (fraction <= 1) return base;
    if (fraction <= 2) return 2 * base;
    if (fraction <= 5) return 5 * base;
    return 10 * base;
}

function formatTimelineSeconds(seconds: number): string {
    if (seconds < 10) return `${formatTickNumber(seconds)}s`;
    const minutes = Math.floor(seconds / 60);
    const wholeSeconds = Math.floor(seconds % 60);
    return `${minutes}:${String(wholeSeconds).padStart(2, "0")}`;
}

function formatSampleTick(sample: number): string {
    if (sample >= 1_000_000) return `${formatTickNumber(sample / 1_000_000)}M`;
    if (sample >= 1_000) return `${formatTickNumber(sample / 1_000)}k`;
    return String(Math.round(sample));
}

function formatTickNumber(value: number): string {
    if (Math.abs(value) >= 100) return String(Math.round(value));
    if (Math.abs(value) >= 10) return value.toFixed(1).replace(/\.0$/, "");
    return value.toFixed(2).replace(/\.?0+$/, "");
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
