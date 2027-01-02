import { FolderOpen } from "lucide-react";
import { useState } from "react";
import type { Asset } from "../../../shared/types.ts";
import { api, fileUrl, uploadAsset, useList } from "../lib/api.ts";

export type LibraryAsset = Asset & { usedBy: string[] };

const KINDS = ["all", "image", "audio", "video"] as const;
const size = (n: number | null) =>
  n == null ? "" : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;

export function Preview({ a }: { a: Asset }) {
  if (a.kind === "image") return <img src={fileUrl(a.file)} alt={a.name ?? ""} />;
  if (a.kind === "audio") return <audio controls preload="none" src={fileUrl(a.file)} />;
  return <video controls preload="metadata" src={fileUrl(a.file)} />;
}

/** Asset library: every image, voice, music track and video, with source and licence. */
export function Library() {
  const { rows, error, setError, reload } = useList<LibraryAsset>("/assets");
  const [kind, setKind] = useState<(typeof KINDS)[number]>("all");
  const [licence, setLicence] = useState("own");
  const [source, setSource] = useState("");
  const [msg, setMsg] = useState("");

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      await reload();
      if (done) setMsg(done);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const upload = (files: FileList | null) =>
    files &&
    run(async () => {
      for (const f of Array.from(files)) await uploadAsset(f, { name: f.name, licence, source });
    }, `Uploaded ${files.length} file(s).`);

  const save = (a: Asset, field: "name" | "source" | "licence" | "notes", value: string) =>
    value !== (a[field] ?? "") && run(() => api(`/assets/${a.id}`, "PATCH", { [field]: value }));

  const shown = rows.filter((a) => kind === "all" || a.kind === kind);
  const missing = rows.filter((a) => !a.licence && a.source !== "Rendered by Content Studio").length;

  return (
    <>
      {error && <p role="alert">{error}</p>}
      <section>
        <h2>Add files</h2>
        <p className="mut">
          Images, voice recordings, music and clips. Record where each came from and whether you may use it. Clips of
          other creators need their permission.
        </p>
        <div className="row">
          <label className="cap">
            Licence for these files
            <input list="licences" value={licence} onChange={(e) => setLicence(e.target.value)} />
          </label>
          <label className="cap">
            Source (tool, site or person)
            <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. Gemini app, my phone" />
          </label>
          <label className="cap">
            Files
            <input
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,audio/*,video/mp4,video/webm"
              onChange={(e) => {
                upload(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <datalist id="licences">
          <option value="own" />
          <option value="CC0 / public domain" />
          <option value="free for commercial use" />
          <option value="creator permission" />
          <option value="licensed (paid)" />
        </datalist>
        {msg && <p className="mut">{msg}</p>}
      </section>

      <section>
        <div className="row">
          <h2>Library · {shown.length}</h2>
          {KINDS.map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k}
            </button>
          ))}
          {missing > 0 && <span className="err">{missing} without a licence</span>}
        </div>
        {!shown.length && (
          <div className="empty">
            <FolderOpen size={28} aria-hidden="true" />
            <p>
              {kind === "all"
                ? "No files yet. Add images, voice recordings, music or clips above."
                : `No ${kind} files yet.`}
            </p>
          </div>
        )}
        <div className="assets">
          {shown.map((a) => (
            <article key={a.id} className="asset">
              <Preview a={a} />
              <input aria-label="Name" defaultValue={a.name ?? ""} onBlur={(e) => save(a, "name", e.target.value)} />
              <label className="cap">
                Source
                <input defaultValue={a.source ?? ""} onBlur={(e) => save(a, "source", e.target.value)} />
              </label>
              <label className="cap">
                Licence {!a.licence && <span className="err">missing</span>}
                <input
                  list="licences"
                  defaultValue={a.licence ?? ""}
                  onBlur={(e) => save(a, "licence", e.target.value)}
                />
              </label>
              <span className="mut">
                {a.kind} · {size(a.size)} · #{a.id}
              </span>
              {a.notes && <small className="mut">{a.notes}</small>}
              {a.usedBy.length > 0 && <small>Used: {a.usedBy.join(", ")}</small>}
              <div className="row">
                <a className="button" href={fileUrl(a.file)} download={a.name ?? a.file}>
                  Download
                </a>
                <button
                  className="danger"
                  onClick={() =>
                    confirm("Delete this file from the library?") && run(() => api(`/assets/${a.id}`, "DELETE"))
                  }
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
