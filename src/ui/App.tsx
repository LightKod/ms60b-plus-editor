import { useEffect, useReducer, useRef, useState } from "preact/hooks";
import { MIDIProxyForWebMIDIAPI } from "../vendor/zoom-explorer/MIDIProxyForWebMIDIAPI.js";
import { backupFile, isEmpty, nameOf, type ImportResult } from "../patch";
import { session, slotNumber } from "../session";
import { SimulatedPedal } from "../sim";
import { AboutDialog, ClearDialog, Dots, ImportDialog, RestoreDialog, SlotActionDialog, UnsavedDialog } from "./Dialogs";
import { Editor } from "./Editor";
import { download, readFiles } from "./files";

type Open =
  | { kind: "import"; found: ImportResult; title: string }
  | { kind: "restore" }
  | { kind: "about" }
  | { kind: "copy" | "swap" | "clear"; slot: number }
  | { kind: "unsaved"; then: () => void };

const supported = "requestMIDIAccess" in navigator;
let realMidi: MIDIProxyForWebMIDIAPI | undefined;
const connectPedal = () => session.connect(realMidi ??= new MIDIProxyForWebMIDIAPI());
const connectDemo = () => session.connect(new SimulatedPedal(), true);

export function App() {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [open, setOpen] = useState<Open>();
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const close = () => setOpen(undefined);
  const ready = session.status === "ready" && !!session.patch;

  useEffect(() => {
    const stop = session.subscribe(() => redraw(0));
    // Reconnect by itself once MIDI access has been granted.
    if (supported) navigator.permissions?.query({ name: "midi", sysex: true } as unknown as PermissionDescriptor)
      .then(p => { if (p.state === "granted") void connectPedal(); }).catch(() => {});
    return stop;
  }, []);
  useEffect(() => { if (!ready) close(); }, [ready]);

  /** Runs an action that would lose unsaved changes, after asking. */
  const guarded = (then: () => void) => session.dirty ? setOpen({ kind: "unsaved", then }) : then();
  const importFiles = async (files: Iterable<File>) => {
    const found = await readFiles(files);
    if (found.presets.length) guarded(() => setOpen({ kind: "import", found, title: "Import presets" }));
    else for (const e of found.errors) session.toast(`Could not import ${e}`, "error");
  };

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || session.status !== "ready" || document.querySelector("dialog[open]")) return;
      const typing = e.target instanceof HTMLInputElement && e.target.type !== "checkbox";
      const key = e.key.toLowerCase();
      if (key === "s") { e.preventDefault(); if (e.target instanceof HTMLElement) e.target.blur(); if (session.dirty) void session.save(); }
      else if (!typing && key === "z") { e.preventDefault(); e.shiftKey ? session.redo() : session.undo(); }
      else if (!typing && key === "y") { e.preventDefault(); session.redo(); }
    };
    const leaving = (e: BeforeUnloadEvent) => { if (session.busy || (session.dirty && !session.demo)) e.preventDefault(); };
    addEventListener("keydown", keys);
    addEventListener("beforeunload", leaving);
    return () => { removeEventListener("keydown", keys); removeEventListener("beforeunload", leaving); };
  }, []);

  const hasFiles = (e: DragEvent) => ready && !!e.dataTransfer?.types.includes("Files");

  return (
    <div class="app" onDragOver={e => { if (hasFiles(e)) { e.preventDefault(); setDropping(!document.querySelector("dialog[open]")); } }}
      onDragLeave={e => { if (!e.relatedTarget) setDropping(false); }}
      onDrop={e => { if (hasFiles(e)) { e.preventDefault(); setDropping(false); if (!document.querySelector("dialog[open]")) void importFiles([...e.dataTransfer!.files]); } }}>
      {ready ? <>
        <header class="top">
          <h1>Preset Editor</h1>
          <span class="status"><i />{session.demo ? "Demo pedal" : `MS-60B+ connected${session.firmware ? `, firmware ${session.firmware}` : ""}`}</span>
          {session.demo && <button class="quiet" onClick={() => void session.disconnect()}>Leave demo</button>}
          <div class="actions">
            <button onClick={() => picker.current!.click()}>Import</button>
            <button onClick={() => download(`${session.demo ? "DEMO" : "MS-60B+"} backup ${new Date().toISOString().slice(0, 10)}.json`, backupFile(session.presets))}>Back up all</button>
            <button onClick={() => setOpen({ kind: "restore" })}>Restore points</button>
            <button class="quiet" onClick={() => setOpen({ kind: "about" })}>About</button>
          </div>
          <input ref={picker} type="file" multiple hidden accept=".zptc,.json,.syx,.txt"
            onChange={e => { const files = [...e.currentTarget.files ?? []]; e.currentTarget.value = ""; if (files.length) void importFiles(files); }} />
        </header>
        <div class="columns">
          <PresetList select={slot => guarded(() => session.selectPreset(slot))} act={(kind, slot) => guarded(() => setOpen({ kind, slot }))} />
          <Editor />
        </div>
        {session.autoSaves && <p class="notice">AUTO SAVE is on, so the pedal stores your edits after a moment by itself. Undo still works. You can turn it off in the pedal's menu.</p>}
        {session.busy && <div class="busy" role="status"><div><span class="spinner" />{session.busy}…<small>Keep the pedal connected.</small></div></div>}
      </> : <Welcome about={() => setOpen({ kind: "about" })} />}

      {dropping && <div class="drop">Drop presets or a backup to import</div>}
      {open?.kind === "about" && <AboutDialog onClose={close} />}
      {ready && open?.kind === "import" && <ImportDialog found={open.found} title={open.title} onClose={close} />}
      {ready && open?.kind === "restore" && <RestoreDialog onClose={close} onPick={(found, title) => guarded(() => setOpen({ kind: "import", found, title }))} />}
      {ready && (open?.kind === "copy" || open?.kind === "swap") && <SlotActionDialog action={open.kind} from={open.slot} onClose={close} />}
      {ready && open?.kind === "clear" && <ClearDialog slot={open.slot} onClose={close} />}
      {ready && open?.kind === "unsaved" && <UnsavedDialog onContinue={open.then} onClose={close} />}
      <div class="toasts" aria-live="polite">
        {session.toasts.map(t => <div key={t.id} class={t.kind}>{t.text}<button class="quiet" aria-label="Dismiss" onClick={() => session.dismiss(t.id)}>✕</button></div>)}
      </div>
    </div>
  );
}

function Welcome({ about }: { about: () => void }) {
  const working = session.status !== "idle";
  return (
    <main class="welcome">
      <div class="pedal" aria-hidden="true"><div class="screen">{session.status === "reading" ? `${Math.round(session.progress * 100)}%` : "MS-60B+"}</div><div class="pots"><i /><i /><i /><i /></div><b /></div>
      <div>
        <h1>Edit your MS-60B+ from the computer</h1>
        {working
          ? <><p role="status">{session.status === "connecting" ? "Looking for the pedal…" : "Reading the presets from the pedal…"}</p><progress value={session.status === "reading" ? session.progress : undefined} /></>
          : <>
            <p>Build effect chains, turn knobs live, and move presets between the pedal and files.</p>
            {session.error && <p class="problem" role="alert">{session.error}</p>}
            {supported
              ? <ol><li>Connect the pedal with a USB-C data cable.</li><li>Press Connect and allow MIDI access when the browser asks.</li></ol>
              : <p class="problem">This browser cannot talk to MIDI devices. Open this page in Chrome or Edge.</p>}
            <div class="actions">
              <button class="primary" disabled={!supported} onClick={() => void connectPedal()}>Connect pedal</button>
              <button onClick={() => void connectDemo()}>Try the demo</button>
            </div>
          </>}
        <p class="legal">Unofficial. Not affiliated with, endorsed by or sponsored by Zoom Corporation. <button class="link" onClick={about}>About and licenses</button></p>
      </div>
    </main>
  );
}

function PresetList(props: { select: (slot: number) => void; act: (kind: "copy" | "swap" | "clear", slot: number) => void }) {
  const [search, setSearch] = useState("");
  const [hideEmpty, setHideEmpty] = useState(false);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => { current.current?.scrollIntoView({ block: "nearest" }); }, [session.slot]);
  const words = search.toLowerCase().trim();
  const shown = session.presets.map((p, slot) => ({ p, slot }))
    .filter(({ p, slot }) => (!hideEmpty || !isEmpty(p)) && (!words || nameOf(p).toLowerCase().includes(words) || slotNumber(slot).includes(words)));
  const slot = session.slot;
  const stored = session.presets[slot];
  return (
    <nav class="presets" aria-label="Presets">
      <div class="presets-top">
        <input type="search" placeholder="Find a preset" aria-label="Find a preset" value={search} onInput={e => setSearch(e.currentTarget.value)} />
        <label><input type="checkbox" checked={hideEmpty} onChange={e => setHideEmpty(e.currentTarget.checked)} />Hide empty</label>
      </div>
      <ul>
        {shown.map(({ p, slot: s }) => {
          const active = s === slot, empty = isEmpty(p);
          return <li key={s}><button ref={active ? current : undefined} aria-current={active ? "true" : undefined} class={empty ? "empty" : ""} onClick={() => props.select(s)}>
            <span class="number">{slotNumber(s)}</span>
            <span class="title">{empty ? "Empty" : nameOf(p)}{active && session.dirty && <em title="Has unsaved changes">edited</em>}</span>
            <Dots patch={p} />
          </button></li>;
        })}
        {shown.length === 0 && <li class="muted">No presets match.</li>}
      </ul>
      <div class="presets-actions" role="group" aria-label={`Actions for preset ${slotNumber(slot)}`}>
        <button disabled={isEmpty(stored)} onClick={() => props.act("copy", slot)}>Copy to…</button>
        <button onClick={() => props.act("swap", slot)}>Swap with…</button>
        <button disabled={isEmpty(stored)} onClick={() => props.act("clear", slot)}>Clear</button>
      </div>
    </nav>
  );
}
