import { useState } from "preact/hooks";
import { allEffects, categories, conflictsWith, effectInfo } from "../effects";
import { decode, effectsOf, isEmpty, nameOf, readPreset, signature, toBytes, type ImportResult } from "../patch";
import { restorePoints, type RestorePoint } from "../restore";
import { session, slotNumber } from "../session";
import type { ZoomPatch } from "../vendor/zoom-explorer/ZoomPatch.js";
import { Dialog } from "./Dialog";

export function Dots({ patch }: { patch: Readonly<ZoomPatch> }) {
  // Right to left, like the pedal's screen.
  return <span class="dots" aria-hidden="true">{effectsOf(patch).filter(e => e.id).map(e =>
    <i style={{ background: effectInfo(e.id).category.color, opacity: e.enabled ? 1 : 0.35 }} />).reverse()}</span>;
}

export const slotLabel = (slot: number) => {
  const p = session.presets[slot];
  return `${slotNumber(slot)}  ${isEmpty(p) ? "– empty –" : nameOf(p)}`;
};

export function SlotSelect(props: { value: number; onChange: (slot: number) => void; label: string; exclude?: number }) {
  return (
    <select aria-label={props.label} value={props.value} onChange={e => props.onChange(Number(e.currentTarget.value))}>
      {session.presets.map((_, i) => i !== props.exclude && <option key={i} value={i}>{slotLabel(i)}</option>)}
    </select>
  );
}

export function EffectBrowser(props: { title: string; replacing?: number; onPick: (id: number) => void; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(0);
  const others = effectsOf(session.patch!).filter((_, i) => i !== props.replacing).map(e => e.id);
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = allEffects.filter(e => (!category || e.category.id === category)
    && words.every(w => `${e.name} ${e.pedalName} ${e.hint} ${e.category.name}`.toLowerCase().includes(w)));
  return (
    <Dialog title={props.title} wide onClose={props.onClose}>
      <div class="browser-top">
        <input type="search" autofocus placeholder="Search: fuzz, octave, amp, chorus…" aria-label="Search effects" value={search} onInput={e => setSearch(e.currentTarget.value)} />
        <div class="tabs" role="group" aria-label="Category">
          <button aria-pressed={category === 0} onClick={() => setCategory(0)}>All</button>
          {categories.map(c =>
            <button key={c.id} aria-pressed={category === c.id} style={{ "--cat": c.color }} onClick={() => setCategory(c.id)}><i />{c.name}</button>)}
        </div>
      </div>
      <div class="effect-grid">
        {shown.map(e => {
          const conflict = conflictsWith(e.id, others);
          return (
            <button key={e.id} class="effect-option" style={{ "--cat": e.category.color }} disabled={!!conflict} onClick={() => props.onPick(e.id)}>
              <strong>{e.name}</strong>
              <span>{conflict ?? e.hint}</span>
              {e.name !== e.pedalName && <small>On the pedal: {e.pedalName}</small>}
            </button>
          );
        })}
        {shown.length === 0 && <p class="muted">No effect matches. Try a shorter word or pick All.</p>}
      </div>
    </Dialog>
  );
}

type Row = { patch: ZoomPatch; warning?: string; slot: number; chosen: boolean };

/** Used for files and for restore points: choose what goes where, then write. */
export function ImportDialog({ found, title, onClose }: { found: ImportResult; title: string; onClose: () => void }) {
  // From a backup, slots that already match the pedal are not worth listing.
  const [listed] = useState(() => found.presets.filter(({ patch, slot }) =>
    slot === undefined || slot >= session.presets.length || signature(session.presets[slot]) !== signature(patch)));
  const matching = found.presets.length - listed.length;
  const [rows, setRows] = useState<Row[]>(() => {
    const free = session.presets.flatMap((p, i) => isEmpty(p) ? [i] : []);
    return listed.map(({ patch, warning, slot }) => {
      const target = slot !== undefined && slot < session.presets.length ? slot : free.shift() ?? session.slot;
      const same = signature(session.presets[target]) === signature(patch);
      return { patch, warning, slot: target, chosen: !warning && !same };
    });
  });
  const update = (i: number, change: Partial<Row>) => setRows(rows.map((r, j) => j === i ? { ...r, ...change } : r));
  const chosen = rows.filter(r => r.chosen);
  const clash = (r: Row) => r.chosen && chosen.filter(o => o.slot === r.slot).length > 1;
  const clashes = rows.some(clash);
  const overwritten = chosen.filter(r => !isEmpty(session.presets[r.slot]) && signature(session.presets[r.slot]) !== signature(r.patch)).length;
  const run = async () => {
    onClose();
    if (await session.write(chosen.map(r => ({ slot: r.slot, bytes: toBytes(r.patch) })), "Writing presets"))
      session.toast(`${chosen.length} ${chosen.length === 1 ? "preset" : "presets"} written to the pedal`);
  };
  return (
    <Dialog title={title} wide onClose={onClose} footer={<>
      <p class="muted">
        {clashes ? "Two presets have the same destination. Change one to continue."
          : overwritten ? `Replaces ${overwritten} ${overwritten === 1 ? "preset" : "presets"} on the pedal. The old versions stay in Restore points.`
          : chosen.length ? "Nothing on the pedal gets overwritten." : "Nothing selected."}
      </p>
      <button onClick={onClose}>Cancel</button>
      <button class="primary" disabled={!chosen.length || clashes} onClick={run}>Write {chosen.length} to pedal</button>
    </>}>
      {found.errors.map(e => <p class="problem">Skipped {e}.</p>)}
      {matching > 0 && <p class="muted">{rows.length === 0 ? "Everything in this file is already on the pedal." : `${matching} more already match the pedal and are not listed.`}</p>}
      {rows.length > 1 && <p class="row-tools">
        <button onClick={() => setRows(rows.map(r => ({ ...r, chosen: !r.warning })))}>Select all</button>
        <button onClick={() => setRows(rows.map(r => ({ ...r, chosen: false })))}>Select none</button>
      </p>}
      <ul class="import-list">
        {rows.map((r, i) => {
          const there = session.presets[r.slot];
          const same = signature(there) === signature(r.patch);
          return (
            <li key={i} class={r.chosen ? "" : "off"}>
              <label><input type="checkbox" checked={r.chosen} onChange={e => update(i, { chosen: e.currentTarget.checked })} />
                <span><strong>{nameOf(r.patch)}</strong> <Dots patch={r.patch} />
                  <small>{effectsOf(r.patch).filter(e => e.id).map(e => effectInfo(e.id).name).join(" → ") || "Empty preset"}</small></span></label>
              <span class="arrow" aria-hidden="true">→</span>
              <span class="destination">
                <SlotSelect label={`Destination for ${nameOf(r.patch)}`} value={r.slot} onChange={slot => update(i, { slot, chosen: true })} />
                <small class={r.warning || clash(r) ? "problem" : ""}>
                  {r.warning ?? (clash(r) ? "Same destination as another preset" : same ? "Already identical on the pedal" : isEmpty(there) ? "Empty slot" : `Replaces "${nameOf(there)}"`)}
                </small>
              </span>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}

export function RestoreDialog(props: { onPick: (found: ImportResult, title: string) => void; onClose: () => void }) {
  const points = restorePoints();
  const when = (p: RestorePoint) => new Date(p.date).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  const open = (point: RestorePoint) => {
    const found: ImportResult = { presets: [], errors: [] };
    point.presets.forEach((data, slot) => {
      try { found.presets.push({ source: point.reason, slot, ...readPreset(decode(data), session.targets) }); }
      catch (e) { found.errors.push(`${slotNumber(slot)}: ${(e as Error).message}`); }
    });
    props.onPick(found, `Restore from ${when(point)}`);
  };
  return (
    <Dialog title="Restore points" onClose={props.onClose}>
      <p class="muted">Copies of the whole pedal, made automatically when you connect and before presets are replaced. They live in this browser only, so use <b>Back up</b> for a file you can keep.</p>
      {points.length === 0 && <p>{session.demo ? "Restore points are only made with a real pedal connected." : "No restore points yet."}</p>}
      <ul class="points">
        {points.map(p => <li><button disabled={session.demo} onClick={() => open(p)}><strong>{when(p)}</strong><span>{p.reason}</span></button></li>)}
      </ul>
    </Dialog>
  );
}

export function SlotActionDialog(props: { action: "copy" | "swap"; from: number; onClose: () => void }) {
  const { action, from } = props;
  const [to, setTo] = useState(() => {
    const free = session.presets.findIndex((p, i) => i !== from && isEmpty(p));
    return action === "copy" && free >= 0 ? free : (from + 1) % session.presets.length;
  });
  const name = nameOf(session.presets[from]);
  const run = () => { props.onClose(); void (action === "copy" ? session.copyTo(from, to) : session.swap(from, to)); };
  return (
    <Dialog title={action === "copy" ? `Copy "${name}"` : `Swap "${name}"`} onClose={props.onClose} footer={<>
      <button onClick={props.onClose}>Cancel</button>
      <button class="primary" onClick={run}>{action === "copy" ? "Copy" : "Swap"}</button>
    </>}>
      <label class="field">{action === "copy" ? "Copy to" : "Swap places with"}
        <SlotSelect label="Destination" value={to} exclude={from} onChange={setTo} /></label>
      {action === "copy" && !isEmpty(session.presets[to]) && <p class="problem">This replaces "{nameOf(session.presets[to])}". The old version stays in Restore points.</p>}
    </Dialog>
  );
}

export function AboutDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="About Preset Editor" onClose={onClose} wide>
      <p>Unofficial. Not affiliated with, endorsed by or sponsored by Zoom Corporation. Zoom and MS-60B+ are named only to say which pedal this works with. All product and brand names belong to their owners.</p>
      <p>Effect names point to the kind of sound. They do not mean the brand owners made or approved anything here.</p>
      <p>This is free software with no warranty. Back up your pedal before you change it.</p>
      <p>Built on <a href="https://github.com/thammer/zoom-explorer" target="_blank" rel="noopener noreferrer">zoom-explorer</a> by Thomas Hammer.</p>
      <pre class="licenses" tabIndex={0} aria-label="License texts">{LEGAL_TEXT}</pre>
    </Dialog>
  );
}

export function ClearDialog({ slot, onClose }: { slot: number; onClose: () => void }) {
  return (
    <Dialog title={`Clear preset ${slotNumber(slot)}?`} onClose={onClose} footer={<>
      <button onClick={onClose}>Cancel</button>
      <button class="primary" onClick={() => { onClose(); void session.clear(slot); }}>Clear</button>
    </>}>
      <p>"{nameOf(session.presets[slot])}" is removed from the pedal.{session.demo ? "" : " The old version stays in Restore points."}</p>
    </Dialog>
  );
}

export function UnsavedDialog(props: { onContinue: () => void; onClose: () => void }) {
  return (
    <Dialog title="Save your changes?" onClose={props.onClose} footer={<>
      <button onClick={props.onClose}>Stay here</button>
      <button onClick={() => { props.onClose(); session.revert(); props.onContinue(); }}>Discard</button>
      <button class="primary" onClick={async () => { props.onClose(); if (await session.save()) props.onContinue(); }}>Save</button>
    </>}>
      <p>"{nameOf(session.patch!)}" has changes that are not stored in the preset yet.</p>
    </Dialog>
  );
}

