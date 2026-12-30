// Preset bytes <-> ZoomPatch, safe structural edits, and file import/export formats.
import { EffectSettings, ZoomPatch } from "./vendor/zoom-explorer/ZoomPatch.js";
import { ZoomDevice } from "./vendor/zoom-explorer/ZoomDevice.js";
import { getSafeFilename, partialArrayStringMatch } from "./vendor/zoom-explorer/tools.js";
import { effectMap, MAX_EFFECTS, PEDAL } from "./effects";

export type Bytes = Uint8Array;
const TARGET_MS60B_PLUS = 0x00080000;
const PARAMS_PER_EFFECT = 19;
/** Size of a preset memory on the pedal. */
const MAX_PATCH_LENGTH = 848;

export const effectsOf = (patch: Readonly<ZoomPatch>): EffectSettings[] => patch.effectSettings ?? [];
export const isEmpty = (patch: Readonly<ZoomPatch>) => effectsOf(patch).every(e => e.id === 0);
export const nameOf = (patch: Readonly<ZoomPatch>) => patch.nameTrimmed || "Untitled";

export function toBytes(patch: Readonly<ZoomPatch>): Bytes {
  // Patches held in the driver's list are frozen and already carry their bytes.
  const bytes = Object.isFrozen(patch) ? patch.ptcfChunk : patch.buildPTCFChunk();
  if (!bytes) throw new Error(`Could not build preset "${patch.name}"`);
  return bytes.slice();
}

export const fromBytes = (bytes: Bytes): ZoomPatch => ZoomPatch.fromPatchData(bytes.slice());

/** What makes two presets sound and read the same. Ignores which effect is selected. */
export function signature(patch: Readonly<ZoomPatch>): string {
  return JSON.stringify([patch.nameTrimmed, patch.tempo, patch.prm2Routing,
    effectsOf(patch).map(e => [e.enabled, e.id, Array.from({ length: PARAMS_PER_EFFECT }, (_, i) => e.parameters[i] ?? 0)])]);
}

/** Name and effect order only: must survive a save exactly. */
export const structure = (patch: Readonly<ZoomPatch>) => JSON.stringify([patch.nameTrimmed, effectsOf(patch).map(e => e.id)]);

/** Applies an edit to a fresh copy. Never edits a ZoomPatch.clone(): see vendor README. */
export function edited(patch: Readonly<ZoomPatch>, edit: (copy: ZoomPatch) => void): ZoomPatch {
  const copy = fromBytes(toBytes(patch));
  edit(copy);
  const effects = effectsOf(copy);
  copy.numEffects = effects.length;
  copy.idBuffer = new ArrayBuffer(32 * 16);
  copy.ids = new Uint32Array(copy.idBuffer, 0, effects.length);
  effects.forEach((e, i) => { copy.ids![i] = e.id; });
  const slot = Math.min(Math.max(copy.currentEffectSlot, 0), effects.length - 1);
  copy.currentEffectSlot = slot;
  copy.prm2EditEffectSlot = slot;
  copy.prm2EditEffectSlotBits = ZoomPatch.effectSlotToPrm2BitPattern(slot, effects.length);
  return fromBytes(toBytes(copy));
}

function newEffect(id: number): EffectSettings {
  const effect = new EffectSettings(PARAMS_PER_EFFECT);
  effect.id = id;
  effect.enabled = true;
  ZoomDevice.setDefaultsForEffect(effect, effectMap);
  return effect;
}

// Slot 0 is first in the chain (nearest the input).
export const addEffect = (patch: ZoomPatch, slot: number, id: number) => edited(patch, p => {
  if (!isEmpty(p) && effectsOf(p).length >= MAX_EFFECTS) throw new Error(`A preset holds up to ${MAX_EFFECTS} effects`);
  p.addEffectInSlot(slot, newEffect(id));
  p.currentEffectSlot = slot;
});
export const replaceEffect = (patch: ZoomPatch, slot: number, id: number) => edited(patch, p => {
  p.changeEffectInSlot(slot, newEffect(id));
  p.currentEffectSlot = slot;
});
export const removeEffect = (patch: ZoomPatch, slot: number) => edited(patch, p => p.deleteEffectInSlot(slot));
export const moveEffect = (patch: ZoomPatch, from: number, to: number) => edited(patch, p => {
  for (let i = from; i !== to; i += Math.sign(to - from)) p.swapEffectsInSlots(i, i + Math.sign(to - from));
});

/** Names are plain ASCII on the pedal. */
export const cleanName = (name: string) => name.replace(/[^\x20-\x7e]/g, "").slice(0, 28);

export function emptyPreset(target: number = TARGET_MS60B_PLUS): ZoomPatch {
  const patch = ZoomPatch.createEmptyPTCFPatch(32);
  patch.target = target;
  return fromBytes(toBytes(patch));
}

export type Imported = {
  source: string;
  patch: ZoomPatch;
  /** Slot the preset came from, when it was part of a backup. */
  slot?: number;
  warning?: string;
};
export type ImportResult = { presets: Imported[]; errors: string[] };

const BACKUP_FORMAT = "zoom-editor-backup";

export function backupFile(patches: ReadonlyArray<Readonly<ZoomPatch>>): string {
  return JSON.stringify({
    format: BACKUP_FORMAT, version: 1, device: PEDAL, date: new Date().toISOString(),
    presets: patches.map((p, slot) => ({ slot: slot + 1, name: nameOf(p), data: encode(toBytes(p)) })),
  }, null, 1);
}

export const presetFileName = (patch: Readonly<ZoomPatch>) => `${getSafeFilename(nameOf(patch)).trim()}.60bp.zptc`;

export function encode(bytes: Bytes): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
export const decode = (text: string): Bytes => Uint8Array.from(atob(text), c => c.charCodeAt(0));

/** Checks bytes from outside before they can get near the pedal. */
export function readPreset(bytes: Bytes, pedalTargets: number = TARGET_MS60B_PLUS): { patch: ZoomPatch; warning?: string } {
  if (!partialArrayStringMatch(bytes, "PTCF"))
    throw new Error("not a preset for the MS Plus series (original MS-60B presets use a different format)");
  const patch = fromBytes(bytes);
  const effects = patch.effectSettings;
  if (!effects || effects.length < 1 || effects.length > MAX_EFFECTS || patch.PRM2 === null || patch.nameName === null
    || effects.some(e => e.parameters.length !== PARAMS_PER_EFFECT))
    throw new Error("the file is damaged or incomplete");
  if (toBytes(patch).length > MAX_PATCH_LENGTH) throw new Error("the preset is too large for the pedal");

  // Other Zoom pedals reuse the same effect IDs for different effects, so check the model first.
  let warning: string | undefined;
  if (((patch.target ?? 0) & pedalTargets) === 0) warning = "Made for a different Zoom pedal. Effects will not match.";
  else if (effects.some(e => !effectMap.has(e.id))) warning = "Uses an effect the MS-60B+ does not have.";
  return { patch, warning };
}

export function readFile(source: string, bytes: Bytes, pedalTargets?: number): ImportResult {
  const result: ImportResult = { presets: [], errors: [] };
  const add = (data: Bytes, label: string, slot?: number) => {
    try { result.presets.push({ source: label, slot, ...readPreset(data, pedalTargets) }); }
    catch (e) { result.errors.push(`${label}: ${(e as Error).message}`); }
  };
  try {
    if (partialArrayStringMatch(bytes, "PTCF")) add(bytes, source);
    else if (bytes[0] === 0xf0) readSysex(bytes);
    else {
      const text = new TextDecoder().decode(bytes).trim();
      if (text.startsWith("{")) readBackup(JSON.parse(text));
      else if (/^f0[\s0-9a-f]+$/i.test(text)) readSysex(Uint8Array.from(text.replace(/\s/g, "").match(/../g) ?? [], h => parseInt(h, 16)));
      else throw new Error("not a preset or backup file");
    }
  } catch (e) {
    result.errors.push(`${source}: ${e instanceof SyntaxError ? "not a readable backup file" : (e as Error).message}`);
  }
  if (result.presets.length === 0 && result.errors.length === 0) result.errors.push(`${source}: no presets found`);
  return result;

  function readSysex(data: Bytes) {
    for (let start = data.indexOf(0xf0); start >= 0; start = data.indexOf(0xf0, start + 1)) {
      const end = data.indexOf(0xf7, start);
      if (end < 0) break;
      const [patchData] = ZoomDevice.sysexToPatchData(data.slice(start, end + 1));
      if (patchData) add(patchData, source);
    }
  }

  function readBackup(file: { format?: unknown; presets?: unknown }) {
    if (file.format !== BACKUP_FORMAT || !Array.isArray(file.presets)) throw new Error("not a Preset Editor backup");
    for (const entry of file.presets) {
      const slot = Number.isInteger(entry?.slot) && entry.slot >= 1 ? entry.slot - 1 : undefined;
      let data: Bytes;
      try { data = decode(String(entry?.data)); } catch { data = new Uint8Array(); }
      add(data, String(entry?.name ?? source), slot);
    }
  }
}
