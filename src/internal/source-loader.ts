import { createChunkBus, type ChunkBus } from "./chunk-bus";
import { createChunkStore, type ChunkStore } from "./chunk-store";
import { createChunkedSource } from "./chunked-source";
import {
    sniffAudioFormatBytes,
    type AudioFormat,
} from "./audio-formats";
import type { Source } from "mediabunny";

export type AudioSourceInput = File | Blob | string | URL;

export type AudioSourceMetadata = {
    name?: string;
    sizeBytes?: number;
    mimeType?: string;
};

export type LoadedAudioSource = {
    blob: Blob;
    source: Source;
    store: ChunkStore;
    chunkBus: ChunkBus;
    format: AudioFormat | null;
    name?: string;
    sizeBytes: number;
    mimeType?: string;
};

export async function loadAudioSource(
    input: AudioSourceInput,
    metadata: AudioSourceMetadata = {},
    signal?: AbortSignal,
): Promise<LoadedAudioSource> {
    const { blob, name, mimeType } = await resolveBlob(input, metadata, signal);
    if (signal?.aborted) throw abortError();

    const store = createChunkStore(blob.size);
    const chunkBus = createChunkBus();
    store.add(0, blob);
    chunkBus.emit({ start: 0, end: blob.size, blob });

    const source = createChunkedSource({
        store,
        loader: { request: () => undefined },
        onChunk: chunkBus.subscribe,
    });
    const head = new Uint8Array(await blob.slice(0, Math.min(64, blob.size)).arrayBuffer());
    const format = sniffAudioFormatBytes(head);

    return {
        blob,
        source,
        store,
        chunkBus,
        format,
        name,
        sizeBytes: metadata.sizeBytes ?? blob.size,
        mimeType,
    };
}

async function resolveBlob(
    input: AudioSourceInput,
    metadata: AudioSourceMetadata,
    signal?: AbortSignal,
): Promise<{ blob: Blob; name?: string; mimeType?: string }> {
    if (input instanceof Blob) {
        const file = input instanceof File ? input : null;
        return {
            blob: input,
            name: metadata.name ?? file?.name,
            mimeType: metadata.mimeType ?? input.type,
        };
    }

    const url = input.toString();
    const response = await fetch(url, { signal });
    if (!response.ok) {
        throw new Error(`failed to fetch audio (${response.status} ${response.statusText})`);
    }
    const blob = await response.blob();
    return {
        blob,
        name: metadata.name ?? nameFromUrl(url),
        mimeType: metadata.mimeType ?? blob.type,
    };
}

function nameFromUrl(url: string): string | undefined {
    try {
        const path = new URL(url, globalThis.location?.href).pathname;
        const name = decodeURIComponent(path.split("/").filter(Boolean).at(-1) ?? "");
        return name || undefined;
    } catch {
        return undefined;
    }
}

function abortError(): DOMException {
    return new DOMException("The operation was aborted.", "AbortError");
}
