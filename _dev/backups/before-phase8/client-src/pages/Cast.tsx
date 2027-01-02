import { UserRound } from "lucide-react";
import { useState } from "react";
import type { Character } from "../../../shared/types.ts";
import { TOOLS } from "../../../shared/tools.ts";
import { Toast } from "../components/Toast.tsx";
import { api, copyText, fileUrl, uploadAsset, useList } from "../lib/api.ts";
import type { LibraryAsset } from "./Library.tsx";

type Form = Omit<Character, "id" | "created" | "refUrl" | "notes"> & { refUrl: string; notes: string };
const EMPTY: Form = { name: "", kind: "character", description: "", refs: [], refUrl: "", notes: "" };

/** A prompt for a character/product sheet: one picture with every angle, used as the reference from then on. */
export const sheetPrompt = (c: Pick<Character, "kind" | "description">) =>
  c.kind === "product"
    ? `Product reference sheet of ${c.description}. Front, back, side and top views plus one close-up of the label, on a plain light-grey background, soft studio light, exact same colours, shape and logo in every view, no other objects, no extra text.`
    : `Character reference sheet of ${c.description}. Full body front view, three-quarter view, side view and back view, plus three head close-ups (neutral, happy, scared), same outfit, hairstyle, proportions and colours in every view, plain light-grey background, even soft light, no text.`;

const refTools = TOOLS.filter((t) => (t.kind === "image" || t.kind === "video") && t.refTip);

/**
 * Phase 7: the cast. A character (or your cat, or a product) is saved once
 * with a fixed description and reference pictures. Ads and posts that use it
 * repeat the description in every prompt, and in-app OpenAI images get the
 * pictures as references, so the face/product stays the same.
 */
export default function Cast() {
  const cast = useList<Character>("/cast");
  const library = useList<LibraryAsset>("/assets");
  const [form, setForm] = useState<Form>(EMPTY);
  const [editing, setEditing] = useState<number | null>(null);
  const [tool, setTool] = useState(refTools[0]?.id ?? "");
  const [msg, setMsg] = useState("");
  const images = library.rows.filter((a) => a.kind === "image");
  const fileOf = (id: number) => library.rows.find((a) => a.id === id)?.file;

  const run = async (f: () => Promise<unknown>, done?: string) => {
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v });

  const save = () =>
    run(
      async () => {
        if (editing) await api(`/cast/${editing}`, "PUT", form);
        else await api("/cast", "POST", form);
        setForm(EMPTY);
        setEditing(null);
        await cast.reload();
      },
      editing ? "Saved." : "Added to the cast.",
    );

  const edit = (c: Character) => {
    setEditing(c.id);
    setForm({
      name: c.name,
      kind: c.kind,
      description: c.description,
      refs: c.refs,
      refUrl: c.refUrl ?? "",
      notes: c.notes ?? "",
    });
    scrollTo({ top: 0, behavior: "smooth" });
  };
  const del = (c: Character) =>
    confirm(`Remove “${c.name}” from the cast? Pictures stay in the Library.`) &&
    run(async () => {
      await api(`/cast/${c.id}`, "DELETE");
      await cast.reload();
    }, "Removed.");

  const upload = (files: FileList | null) =>
    files &&
    run(async () => {
      const ids: number[] = [];
      for (const f of Array.from(files).slice(0, 8 - form.refs.length))
        ids.push(
          await uploadAsset(f, { name: `${form.name || "Cast"} reference`, source: "uploaded", licence: "own" }),
        );
      await library.reload();
      setForm((cur) => ({ ...cur, refs: [...cur.refs, ...ids].slice(0, 8) }));
    }, "Pictures added.");

  const tip = refTools.find((t) => t.id === tool);

  return (
    <>
      <Toast msg={msg} onDone={() => setMsg("")} />
      <div className="grid">
        <section className="card">
          <h2>{editing ? "Edit cast member" : "Add a character or product"}</h2>
          <p className="mut">
            Describe the look once, the same way every time, and add 1–8 reference pictures (a clear front photo, a side
            view, a character sheet). Pick them in the Ad maker and Post maker to keep the same face, cat or product in
            every scene.
          </p>
          <div className="form-grid">
            <label>
              Name *
              <input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Mishti the cat" />
            </label>
            <label>
              Type
              <select value={form.kind} onChange={(e) => set("kind", e.target.value as Form["kind"])}>
                <option value="character">Character / pet / person</option>
                <option value="product">Product</option>
              </select>
            </label>
            <label className="span2">
              Fixed description * <small className="mut">(repeated word for word in every prompt)</small>
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="a small ginger tabby cat with white paws, green eyes, a red collar with a gold bell"
              />
            </label>
            <label className="span2">
              Public reference link (optional, https)
              <input
                value={form.refUrl}
                onChange={(e) => set("refUrl", e.target.value)}
                placeholder="for tools that need an image URL (e.g. Midjourney character reference)"
              />
            </label>
            <label className="span2">
              Notes
              <input
                value={form.notes}
                onChange={(e) => set("notes", e.target.value)}
                placeholder="seed, voice, things to avoid…"
              />
            </label>
          </div>
          <h3>Reference pictures ({form.refs.length}/8)</h3>
          <div className="ref-grid">
            {form.refs.map((id) => (
              <figure key={id} className="ref">
                {fileOf(id) ? <img src={fileUrl(fileOf(id)!)} alt="" /> : <span className="mut">#{id}</span>}
                <button
                  className="sm"
                  aria-label="Remove picture"
                  onClick={() =>
                    set(
                      "refs",
                      form.refs.filter((x) => x !== id),
                    )
                  }
                >
                  ✕
                </button>
              </figure>
            ))}
          </div>
          <div className="row wrap">
            <label className="btn sm file">
              Upload pictures
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={(e) => upload(e.target.files)}
              />
            </label>
            <select
              value=""
              onChange={(e) =>
                e.target.value && set("refs", [...new Set([...form.refs, Number(e.target.value)])].slice(0, 8))
              }
            >
              <option value="">…or add from the Library</option>
              {images
                .filter((a) => !form.refs.includes(a.id))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name || `#${a.id}`}
                  </option>
                ))}
            </select>
          </div>
          <div className="row">
            <button className="main" disabled={!form.name.trim() || !form.description.trim()} onClick={save}>
              {editing ? "Save" : "Add to cast"}
            </button>
            {form.description.trim() && (
              <button onClick={() => run(() => copyText(sheetPrompt(form)), "Character sheet prompt copied.")}>
                Copy character-sheet prompt
              </button>
            )}
            {editing && (
              <button
                onClick={() => {
                  setEditing(null);
                  setForm(EMPTY);
                }}
              >
                Cancel
              </button>
            )}
          </div>
        </section>

        <section className="card">
          <h2>Your cast</h2>
          {cast.rows.length === 0 ? (
            <div className="empty">
              <UserRound size={28} aria-hidden="true" />
              <p>No characters yet. Add your main character, pet or product on the left.</p>
            </div>
          ) : (
            <ul className="cast-list">
              {cast.rows.map((c) => (
                <li key={c.id} className="cast-item">
                  <div className="cast-thumbs">
                    {c.refs
                      .slice(0, 3)
                      .map((id) => (fileOf(id) ? <img key={id} src={fileUrl(fileOf(id)!)} alt="" /> : null))}
                    {!c.refs.length && <UserRound size={26} aria-hidden="true" />}
                  </div>
                  <div className="grow">
                    <b>{c.name}</b> <span className="chip plain">{c.kind}</span>
                    <p className="mut clamp">{c.description}</p>
                    <small className="mut">
                      {c.refs.length} picture(s){c.refUrl ? " · link" : ""}
                    </small>
                  </div>
                  <div className="stack">
                    <button className="sm" onClick={() => edit(c)}>
                      Edit
                    </button>
                    <button
                      className="sm"
                      onClick={() => run(() => copyText(sheetPrompt(c)), "Character sheet prompt copied.")}
                    >
                      Sheet prompt
                    </button>
                    <button className="sm danger" onClick={() => del(c)}>
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h2>How to keep them the same in each app</h2>
          <div className="form-grid">
            <label className="span2">
              App
              <select value={tool} onChange={(e) => setTool(e.target.value)}>
                {refTools.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} ({t.kind})
                  </option>
                ))}
              </select>
            </label>
          </div>
          {tip && <p className="notice">{tip.refTip}</p>}
          <ol className="tips">
            <li>Make one character sheet (copy the prompt above) and save the best result as the first reference.</li>
            <li>Keep the fixed description word for word; change only the action and the place.</li>
            <li>Use the same style words and the same format (9:16, 4:5…) for a whole series.</li>
            <li>In-app ChatGPT images (paid, locked) send the reference pictures automatically.</li>
          </ol>
        </section>
      </div>
    </>
  );
}
