import { useEffect, useState } from "react";
import { api } from "../lib/api.ts";

type Tts = {
  monthChars: number;
  monthLimit: number | null;
  services: { id: string; name: string; ready: boolean; reason?: string }[];
  voices: Record<string, { id: string; label: string; lang: string }[]>;
};

type Props = {
  /** Makes sure the video script exists and returns its id. */
  scriptId: () => Promise<number>;
  /** Characters that will be spoken (for the cost warning). */
  chars: number;
  onDone: (assetId: number) => void;
  onMessage: (m: string) => void;
};

/**
 * Phase 7: text to speech with a speech service (Azure AI Speech, Gemini
 * speech, Sarvam AI). Paid and locked: needs ALLOW_PAID_MEDIA=yes, the
 * service's key, a confirm click, and stays under TTS_MONTHLY_CHARS.
 */
export function VoiceService({ scriptId, chars, onDone, onMessage }: Props) {
  const [tts, setTts] = useState<Tts | null>(null);
  const [service, setService] = useState("azure");
  const [voice, setVoice] = useState("");
  const [style, setStyle] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Tts>("/media/tts").then(
      (t) => {
        setTts(t);
        const first = t.services.find((s) => s.ready) ?? t.services[0];
        if (first) {
          setService(first.id);
          setVoice(t.voices[first.id]?.[0]?.id ?? "");
        }
      },
      () => {},
    );
  }, []);

  if (!tts) return null;
  const svc = tts.services.find((s) => s.id === service);
  const voices = tts.voices[service] ?? [];

  const make = async () => {
    if (!svc?.ready) return;
    const used = `${tts.monthChars}${tts.monthLimit ? ` of your ${tts.monthLimit} limit` : ""}`;
    if (
      !confirm(
        `This uses PAID ${svc.name} credits (free tiers may cover it): about ${chars} characters.\nUsed this month: ${used}.\n\nContinue?`,
      )
    )
      return;
    setBusy(true);
    try {
      const id = await scriptId();
      const { assetId } = await api<{ assetId: number }>(`/scripts/${id}/voice/service`, "POST", {
        service,
        voice,
        style: style || undefined,
        confirmPaid: true,
      });
      onDone(assetId);
      onMessage(`Voice-over made with ${svc.name}.`);
      setTts(await api<Tts>("/media/tts"));
    } catch (e) {
      onMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="tools-box voice-service">
      <summary>AI voice service (Hindi & English): Azure · Gemini · Sarvam</summary>
      <div className="form-grid">
        <label>
          Service
          <select
            value={service}
            onChange={(e) => {
              setService(e.target.value);
              setVoice(tts.voices[e.target.value]?.[0]?.id ?? "");
            }}
          >
            {tts.services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.ready ? "" : " (locked)"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Voice
          <select value={voice} onChange={(e) => setVoice(e.target.value)}>
            {voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        {service === "gemini-tts" && (
          <label className="span2">
            How to say it (optional)
            <input
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              placeholder="slow, spooky whisper, with pauses"
            />
          </label>
        )}
      </div>
      {svc && !svc.ready && <p className="mut">Locked: {svc.reason}</p>}
      <div className="row wrap">
        <button className="main" disabled={busy || !svc?.ready || !voice} onClick={make}>
          {busy ? "Working…" : "Make voice-over (paid)"}
        </button>
        <span className="mut">
          {chars} characters · this month {tts.monthChars}
          {tts.monthLimit ? ` / ${tts.monthLimit}` : ""}
        </span>
      </div>
    </details>
  );
}
