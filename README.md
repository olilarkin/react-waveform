# @olilarkin/waveform-react

React component for an audio file player with a synchronized waveform and reassigned spectrogram display.

It is based on the audio analysis and WebAssembly DSP approach from `@counterpoint-studio/audio-file-mcp-app`, packaged for normal React applications.

## Install

```bash
npm install @olilarkin/waveform-react
```

```tsx
import {
  WaveformSpectrogramPlayer,
  type WaveformSpectrogramPlayerHandle,
} from "@olilarkin/waveform-react";
import "@olilarkin/waveform-react/style.css";
```

## Usage

```tsx
import { useRef, useState } from "react";
import {
  WaveformSpectrogramPlayer,
  type WaveformSpectrogramPlayerHandle,
} from "@olilarkin/waveform-react";
import "@olilarkin/waveform-react/style.css";

export function AudioInspector() {
  const [file, setFile] = useState<File | null>(null);
  const player = useRef<WaveformSpectrogramPlayerHandle>(null);

  return (
    <>
      <input
        type="file"
        accept="audio/*"
        onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)}
      />
      <WaveformSpectrogramPlayer
        ref={player}
        source={file}
        metadata={{ name: file?.name }}
        loopSelection
        onReady={(info) => console.log("ready", info)}
        onRegionChange={(region) => console.log("region", region)}
        onError={(error) => console.error(error)}
      />
    </>
  );
}
```

`source` accepts a `File`, `Blob`, URL string, or `URL`. URL sources are fetched as a full blob in this first version.

## Props

- `source?: File | Blob | string | URL | null`
- `metadata?: { name?: string; sizeBytes?: number; mimeType?: string }`
- `loopSelection?: boolean` defaults to `true`
- `defaultViewMode?: "waveform" | "spectrum" | "both"` defaults to `"both"`
- `autoPlay?: boolean` defaults to `false`
- `className?: string`
- `style?: React.CSSProperties`
- `onReady(info)`
- `onPlaybackChange(playing)`
- `onPositionChange(position)`
- `onRegionChange(region)`
- `onMetricsChange(metrics)`
- `onError(error)`

The imperative ref exposes `play()`, `pause()`, `seek(seconds)`, `setLoopRegion(start,end)`, and `clearLoopRegion()`.

## Styling

Import `@olilarkin/waveform-react/style.css`. The component is scoped under `.wr-player` and defaults to a compact `240px` height.

Useful CSS variables:

```css
.wr-player {
  --wr-accent: #e6007e;
  --wr-spectrogram-height: 60px;
  --wr-color-text: #111;
  --wr-color-text-muted: #666;
  --wr-color-border: #dcdcdc;
  --wr-color-background: #ececec;
}
```

## WASM DSP

The package includes an inlined WebAssembly DSP module for FFT, loudness, and spectrogram rendering, with a JavaScript fallback for environments that block WebAssembly compilation.

Regenerate DSP artifacts only when the C/vendor DSP sources change:

```bash
pnpm run build:dsp
```

This requires an active Emscripten SDK environment.

## Development

```bash
pnpm install
pnpm test
pnpm typecheck
pnpm build
pnpm dev
```

## License

ISC. Portions of the audio engine are adapted from `@counterpoint-studio/audio-file-mcp-app`; see `NOTICE`.
