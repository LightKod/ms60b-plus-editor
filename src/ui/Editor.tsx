import { useState } from "preact/hooks";
import { effectInfo, MAX_EFFECTS, paramsOf } from "../effects";
import { addEffect, effectsOf, isEmpty, moveEffect, nameOf, presetFileName, removeEffect, replaceEffect, toBytes } from "../patch";
import { session, slotNumber } from "../session";
import { Control } from "./Control";
import { EffectBrowser } from "./Dialogs";
import { download } from "./files";

type Picking = { mode: "add" | "replace"; slot: number };

export function Editor() {
  const patch = session.patch!;
  const effects = effectsOf(patch);
  const empty = isEmpty(patch);
  const [picking, setPicking] = useState<Picking>();
  const [dragged, setDragged] = useState<number>();
  const [over, setOver] = useState<number>();
  const full = !empty && effects.length >= MAX_EFFECTS;
  const selected = Math.min(session.effectSlot, effects.length - 1);

  const pick = (id: number) => {
    const { mode, slot } = picking!;
    setPicking(undefined);
    session.edit(`${mode} ${Date.now()}`, p => mode === "add" ? addEffect(p, slot, id) : replaceEffect(p, slot, id), slot);
  };
  const move = (from: number, to: number) => {
    if (from !== to) session.edit(`move ${Date.now()}`, p => moveEffect(p, from, to), to);
  };
  const addButton = (slot: number, text: string) =>
    <button class="add" title={text} aria-label={text} onClick={() => setPicking({ mode: "add", slot })}>+</button>;

  return (
    <main class="editor">
      <section class="preset-head">
        <span class="number">{slotNumber(session.slot)}</span>
        <Name key={`${session.slot} ${patch.name}`} name={nameOf(patch)} />
        <Tempo key={`${session.slot} ${patch.tempo}`} tempo={patch.tempo} />
        <div class="actions">
          <button class="quiet" title="Undo (Ctrl+Z)" disabled={!session.canUndo} onClick={() => session.undo()}>Undo</button>
          <button class="quiet" title="Redo (Ctrl+Y)" disabled={!session.canRedo} onClick={() => session.redo()}>Redo</button>
          <button onClick={() => download(presetFileName(patch), toBytes(patch))}>Export</button>
          <button class="primary" title="Save to the pedal (Ctrl+S)" disabled={!session.dirty} onClick={() => void session.save()}>{session.dirty ? "Save to pedal" : "Saved"}</button>
        </div>
      </section>
      {patch.descriptionEnglishTrimmed && <p class="description">{patch.descriptionEnglishTrimmed}</p>}

      <section class="chain" aria-label="Effect chain, input on the right as on the pedal">
        <span class="jack">Out</span>
        {empty
          ? <button class="first" onClick={() => setPicking({ mode: "add", slot: 0 })}><b>+</b>Add the first effect</button>
          : <>
            {!full && addButton(effects.length, "Add an effect at the end")}
            {effects.map((e, slot) => {
              const info = effectInfo(e.id);
              return (
                <div class="stage" key={slot}>
                  <button class={`lcd ${over === slot && dragged !== slot ? "over" : ""}`} style={{ "--cat": info.category.color }}
                    aria-pressed={slot === selected} aria-label={`${info.name}, ${e.enabled ? "on" : "off"}`} data-off={!e.enabled}
                    draggable onClick={() => session.selectEffect(slot)}
                    onDragStart={ev => { ev.dataTransfer!.setData("text/plain", info.name); ev.dataTransfer!.effectAllowed = "move"; setDragged(slot); }}
                    onDragOver={ev => { if (dragged !== undefined) { ev.preventDefault(); setOver(slot); } }}
                    onDragEnd={() => { setDragged(undefined); setOver(undefined); }}
                    onDrop={ev => { ev.preventDefault(); if (dragged !== undefined) move(dragged, slot); setDragged(undefined); setOver(undefined); }}>
                    <small>{info.category.name}</small>
                    <strong>{info.name}</strong>
                    <small class="pedal-name">{info.pedalName}</small>
                  </button>
                  <button class="stomp" role="switch" aria-checked={e.enabled} aria-label={`${info.name} on or off`} title={e.enabled ? "Turn off" : "Turn on"} onClick={() => session.toggleEffect(slot)}><i /></button>
                  {!full && slot > 0 && addButton(slot, `Add an effect before ${info.name}`)}
                </div>
              );
            }).reverse()}
            {!full && addButton(0, "Add an effect at the start")}
          </>}
        <span class="jack">In</span>
      </section>

      {!empty && <EffectPanel slot={selected} count={effects.length} move={move} replace={() => setPicking({ mode: "replace", slot: selected })} />}

      {picking && <EffectBrowser title={picking.mode === "add" ? "Add an effect" : `Replace ${effectInfo(effects[picking.slot].id).name}`}
        replacing={picking.mode === "replace" ? picking.slot : undefined} onPick={pick} onClose={() => setPicking(undefined)} />}
    </main>
  );
}

function EffectPanel({ slot, count, move, replace }: { slot: number; count: number; move: (from: number, to: number) => void; replace: () => void }) {
  const effect = effectsOf(session.patch!)[slot];
  const info = effectInfo(effect.id);
  const params = paramsOf(effect.id);
  return (
    <section class="panel" style={{ "--cat": info.category.color }} aria-label={`${info.name} settings`}>
      <header>
        <div><h2>{info.name}{!effect.enabled && <em>Off</em>}</h2><p>{info.hint}</p></div>
        <div class="actions">
          <button class="quiet" disabled={slot === count - 1} onClick={() => move(slot, slot + 1)}>← Move left</button>
          <button class="quiet" disabled={slot === 0} onClick={() => move(slot, slot - 1)}>Move right →</button>
          <button onClick={replace}>Replace</button>
          <button onClick={() => session.edit(`remove ${Date.now()}`, p => removeEffect(p, slot))}>Remove</button>
        </div>
      </header>
      <div class="controls">
        {params.map(p => <Control key={`${session.slot} ${slot} ${effect.id} ${p.index}`} param={p} value={effect.parameters[p.index] ?? 0}
          onChange={v => session.setParameter(slot, p.index, v)} />)}
        {params.length === 0 && <p class="muted">This effect has no settings to adjust here.</p>}
      </div>
    </section>
  );
}

function Name({ name }: { name: string }) {
  const [text, setText] = useState(name);
  return <input class="name" aria-label="Preset name" maxLength={28} value={text} spellcheck={false}
    onInput={e => setText(e.currentTarget.value)}
    onBlur={() => { if (text !== name) session.rename(text); }}
    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") setText(name); }} />;
}

function Tempo({ tempo }: { tempo: number }) {
  const [text, setText] = useState(String(tempo));
  const apply = () => {
    const bpm = Number(text);
    if (text.trim() === "" || !Number.isFinite(bpm)) setText(String(tempo));
    else if (bpm !== tempo) { session.setTempo(bpm); setText(String(session.patch?.tempo ?? tempo)); }
  };
  return <label class="tempo"><input inputMode="numeric" aria-label="Tempo in BPM, 40 to 250" value={text} onInput={e => setText(e.currentTarget.value)}
    onBlur={apply} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />BPM</label>;
}
