import type { SerializedWaveformPyramid } from "./analysis/waveform-pyramid";
import type { SerializedSpectrogramOverview } from "./analysis/spectrogram";

const DB_VERSION = 1;
const STORE = "entries";
const CACHE_FORMAT_VERSION = 1;
const DEFAULT_MAX_BYTES = 80 * 1024 * 1024;

export type AnalysisCacheOptions =
    | boolean
    | {
          maxBytes?: number;
          namespace?: string;
      };

export type AnalysisCacheConfig = {
    enabled: boolean;
    maxBytes: number;
    namespace: string;
};

export type AnalysisCacheKeyInput = {
    name?: string;
    sizeBytes: number;
    mimeType?: string;
    durationSeconds?: number | null;
};

export type AnalysisCacheEntry = {
    key: string;
    namespace: string;
    version: number;
    bytes: number;
    lastAccessed: number;
    waveform?: SerializedWaveformPyramid;
    spectrogram?: SerializedSpectrogramOverview;
};

export function normalizeAnalysisCacheOptions(
    options: AnalysisCacheOptions | undefined,
): AnalysisCacheConfig {
    if (options === false) {
        return { enabled: false, maxBytes: 0, namespace: "default" };
    }
    if (options === true || options === undefined) {
        return {
            enabled: true,
            maxBytes: DEFAULT_MAX_BYTES,
            namespace: "default",
        };
    }
    return {
        enabled: true,
        maxBytes: Math.max(0, options.maxBytes ?? DEFAULT_MAX_BYTES),
        namespace: options.namespace ?? "default",
    };
}

export function makeAnalysisCacheKey(input: AnalysisCacheKeyInput): string {
    return [
        `v${CACHE_FORMAT_VERSION}`,
        input.name ?? "",
        input.sizeBytes,
        input.mimeType ?? "",
        input.durationSeconds && Number.isFinite(input.durationSeconds)
            ? input.durationSeconds.toFixed(6)
            : "",
    ].join("|");
}

export type AnalysisCacheStore = {
    load(key: string): Promise<AnalysisCacheEntry | null>;
    save(entry: Omit<AnalysisCacheEntry, "lastAccessed" | "version">): Promise<void>;
};

export function createAnalysisCacheStore(
    config: AnalysisCacheConfig,
): AnalysisCacheStore | null {
    if (!config.enabled || typeof indexedDB === "undefined") return null;

    async function open(): Promise<IDBDatabase> {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(`waveform-react-analysis:${config.namespace}`, DB_VERSION);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE)) {
                    db.createObjectStore(STORE, { keyPath: "key" });
                }
            };
            req.onerror = () => reject(req.error);
            req.onsuccess = () => resolve(req.result);
        });
    }

    async function withStore<T>(
        mode: IDBTransactionMode,
        fn: (store: IDBObjectStore) => IDBRequest<T> | void,
    ): Promise<T | undefined> {
        const db = await open();
        try {
            return await new Promise<T | undefined>((resolve, reject) => {
                const tx = db.transaction(STORE, mode);
                const store = tx.objectStore(STORE);
                const req = fn(store);
                let result: T | undefined;
                if (req) {
                    req.onsuccess = () => {
                        result = req.result;
                    };
                    req.onerror = () => reject(req.error);
                }
                tx.oncomplete = () => resolve(result);
                tx.onerror = () => reject(tx.error);
                tx.onabort = () => reject(tx.error);
            });
        } finally {
            db.close();
        }
    }

    return {
        async load(key) {
            try {
                const entry = await withStore<AnalysisCacheEntry | undefined>(
                    "readwrite",
                    (store) => store.get(key),
                );
                if (!entry || entry.version !== CACHE_FORMAT_VERSION) return null;
                entry.lastAccessed = Date.now();
                await withStore("readwrite", (store) => {
                    store.put(entry);
                });
                return entry;
            } catch {
                return null;
            }
        },
        async save(entry) {
            try {
                const next: AnalysisCacheEntry = {
                    ...entry,
                    version: CACHE_FORMAT_VERSION,
                    lastAccessed: Date.now(),
                };
                await withStore("readwrite", (store) => {
                    store.put(next);
                });
                await evictIfNeeded(config.maxBytes);
            } catch {
                // Cache is intentionally fail-open.
            }
        },
    };

    async function evictIfNeeded(maxBytes: number): Promise<void> {
        if (maxBytes <= 0) return;
        const entries = await withStore<AnalysisCacheEntry[]>("readonly", (store) =>
            store.getAll(),
        );
        if (!entries) return;
        let total = entries.reduce((sum, entry) => sum + (entry.bytes || 0), 0);
        if (total <= maxBytes) return;
        const sorted = entries.sort((a, b) => a.lastAccessed - b.lastAccessed);
        await withStore("readwrite", (store) => {
            for (const entry of sorted) {
                if (total <= maxBytes) break;
                store.delete(entry.key);
                total -= entry.bytes || 0;
            }
        });
    }
}

export function estimateWaveformBytes(
    waveform: SerializedWaveformPyramid | undefined,
): number {
    if (!waveform) return 0;
    let bytes = 64;
    for (const level of waveform.levels) {
        bytes += level.min.byteLength + level.max.byteLength + 16;
    }
    return bytes;
}

export function estimateSpectrogramBytes(
    spectrogram: SerializedSpectrogramOverview | undefined,
): number {
    if (!spectrogram) return 0;
    return 96 + spectrogram.rgba.byteLength;
}
