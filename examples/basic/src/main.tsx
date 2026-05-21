import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { WaveformSpectrogramPlayer } from "../../../src";
import "../../../src/styles/player.css";
import "./style.css";

function Demo() {
    const [file, setFile] = useState<File | null>(null);
    const [url, setUrl] = useState("");
    const [source, setSource] = useState<File | string | null>(null);

    return (
        <main>
            <section className="toolbar">
                <label>
                    <span>Audio file</span>
                    <input
                        type="file"
                        accept="audio/*"
                        onChange={(event) => {
                            const next = event.currentTarget.files?.[0] ?? null;
                            setFile(next);
                            setSource(next);
                        }}
                    />
                </label>
                <form
                    onSubmit={(event) => {
                        event.preventDefault();
                        setSource(url.trim() || file);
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
            </section>
            <WaveformSpectrogramPlayer
                source={source}
                metadata={{ name: file?.name }}
                onError={(error) => console.error(error)}
            />
        </main>
    );
}

createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <Demo />
    </StrictMode>,
);
