// Everything the UI can do to the pedal. One instance; the UI re-renders on every change().
import { ZoomDevice } from "./vendor/zoom-explorer/ZoomDevice.js";
import type { ZoomPatch } from "./vendor/zoom-explorer/ZoomPatch.js";
import type { IMIDIProxy } from "./vendor/zoom-explorer/midiproxy.js";
import { getMIDIDeviceList } from "./vendor/zoom-explorer/miditools.js";
import { sleepForAWhile } from "./vendor/zoom-explorer/tools.js";
import { PEDAL } from "./effects";
import { addRestorePoint } from "./restore";
import * as P from "./patch";
import type { Bytes } from "./patch";

export type Status = "idle" | "connecting" | "reading" | "ready";
export type Toast = { id: number; text: string; kind: "ok" | "error" };

const COALESCE_MS = 800;
const HISTORY_LIMIT = 200;

export class Session {
  status: Status = "idle";
  error: string | undefined;
  progress = 0;
  demo = false;
  firmware = "";
  /** Text shown while the pedal is being written. All editing waits. */
  busy: string | undefined;
  /** Seen the pedal store an edit by itself. */
  autoSaves = false;
  effectSlot = 0;
  toasts: Toast[] = [];

  private device: ZoomDevice | undefined;
  private midi: IMIDIProxy | undefined;
  private undoStack: Bytes[] = [];
  private redoStack: Bytes[] = [];
  private last: Bytes | undefined;
  private lastEdit = { key: "", time: 0 };
  private listeners = new Set<() => void>();
  private nextToast = 1;

  subscribe(listener: () => void) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  change() { for (const l of this.listeners) l(); }

  toast(text: string, kind: Toast["kind"] = "ok") {
    const toast = { id: this.nextToast++, text, kind };
    this.toasts = [...this.toasts.slice(-3), toast];
    this.change();
    setTimeout(() => this.dismiss(toast.id), kind === "error" ? 12000 : 3500);
  }
  dismiss(id: number) { this.toasts = this.toasts.filter(t => t.id !== id); this.change(); }

  // ---- state ----

  get presets(): ReadonlyArray<Readonly<ZoomPatch>> { return this.device?.patchList ?? []; }
  get slot(): number { return this.device?.currentMemorySlotNumber ?? 0; }
  get patch(): ZoomPatch | undefined { return this.device?.currentPatch; }
  get dirty(): boolean {
    const stored = this.presets[this.slot];
    return this.patch !== undefined && stored !== undefined && P.signature(this.patch) !== P.signature(stored);
  }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }
  /** Model bits used by presets on this pedal, to recognise presets made for other models. */
  get targets(): number | undefined {
    return this.presets.reduce((bits, p) => bits | (p.target ?? 0), 0) || undefined;
  }

  // ---- connecting ----

  async connect(midi: IMIDIProxy, demo = false) {
    if (this.status !== "idle") return;
    this.status = "connecting";
    this.error = undefined;
    this.demo = demo;
    this.change();
    try {
      if (!midi.enabled) await midi.enable();
      if (this.midi !== midi) {
        this.midi = midi;
        midi.addConnectionListener((id, _type, state) => {
          if (this.midi !== midi) return;
          if (state === "disconnected" && this.device && [this.device.deviceInfo.inputID, this.device.deviceInfo.outputID].includes(id))
            void this.disconnect("The pedal was disconnected. Plug it back in to continue.");
          else if (state === "connected" && this.status === "idle" && !demo)
            setTimeout(() => { if (this.midi === midi) void this.connect(midi); }, 1500); // let USB settle
        });
      }
      const found = await getMIDIDeviceList(midi, midi.inputs, midi.outputs, 100, false);
      const info = found.find(d => d.deviceName === PEDAL);
      if (!info) {
        const other = found.find(d => d.manufacturerID[0] === 0x52);
        throw new Error(other
          ? `Found a Zoom ${other.deviceName}, but this editor only supports the ${PEDAL}.`
          : `No ${PEDAL} found. Use a USB-C cable that carries data, turn the pedal on, and close other apps that use it (including other browser tabs).`);
      }
      const device = this.device = new ZoomDevice(midi, info);
      await device.open();
      // A reply lost during the driver's probing makes it treat that command as unsupported.
      if (!device.isPTCFPatchFormatSupported || !device.currentPatch)
        throw new Error("The pedal did not answer as expected. Check the cable and try again.");
      this.firmware = String.fromCharCode(...info.versionNumber).trim();
      this.status = "reading";
      this.progress = 0;
      this.change();
      const complete = await device.updatePatchListFromPedal((done, total) => {
        this.progress = done / total;
        if (done % 5 === 0) this.change();
      });
      if (this.device !== device) return; // unplugged meanwhile
      if (!complete || device.patchList.length === 0)
        throw new Error("The pedal stopped answering while its presets were being read. Unplug it, plug it back in and try again.");

      device.parameterEditEnable();
      device.autoRequestCurrentPatch = true;
      device.autoRequestProgramChange = true;
      device.addMemorySlotChangedListener(() => this.presetSwitched());
      device.addCurrentPatchChangedListener(() => this.commit("pedal"));
      device.addEffectParameterChangedListener(() => this.commit("pedal"));
      device.addEffectSlotChangedListener((_d, slot) => { this.effectSlot = slot; this.change(); });
      device.addTempoChangedListener((_d, tempo) => { if (device.currentPatch) device.currentPatch.tempo = tempo; this.commit("pedal"); });
      device.addPatchChangedListener((_d, slot) => {
        if (!this.busy && slot === this.slot) this.autoSaves = true;
        this.change();
      });
      this.status = "ready";
      this.presetSwitched();
      this.keepRestorePoint("When connected");
    } catch (e) {
      const denied = e instanceof DOMException && (e.name === "SecurityError" || e.name === "NotAllowedError");
      await this.disconnect(denied
        ? "The browser blocked MIDI access. Click the icon left of the address, allow MIDI devices, then try again."
        : e instanceof Error ? e.message : String(e));
    }
  }

  async disconnect(message?: string) {
    const device = this.device;
    this.device = undefined;
    this.status = "idle";
    this.busy = undefined;
    this.autoSaves = false;
    this.error = message;
    this.change();
    if (device?.isOpen) try { await device.close(); } catch { /* the port is already gone */ }
  }

  // ---- history ----

  private presetSwitched() {
    this.undoStack = [];
    this.redoStack = [];
    this.last = this.patch && P.toBytes(this.patch);
    this.effectSlot = Math.min(this.patch?.currentEffectSlot ?? 0, Math.max(0, (this.patch?.effectSettings?.length ?? 1) - 1));
    this.change();
  }

  /** Records the state before the latest change. Rapid changes with the same key become one undo step. */
  private commit(key: string) {
    key = this.ownKey ?? key;
    const patch = this.patch;
    if (patch && this.last && P.signature(patch) !== P.signature(P.fromBytes(this.last))) {
      const now = Date.now();
      if (key !== this.lastEdit.key || now - this.lastEdit.time > COALESCE_MS || this.undoStack.length === 0)
        this.undoStack = [...this.undoStack.slice(-HISTORY_LIMIT), this.last];
      this.redoStack = [];
      this.lastEdit = { key, time: now };
      this.last = P.toBytes(patch);
    }
    this.effectSlot = Math.min(this.effectSlot, Math.max(0, (patch?.effectSettings?.length ?? 1) - 1));
    this.change();
  }

  undo() { this.step(this.undoStack, this.redoStack); }
  redo() { this.step(this.redoStack, this.undoStack); }
  private step(from: Bytes[], to: Bytes[]) {
    const target = from.pop();
    if (!target || !this.last || this.busy) return;
    to.push(this.last);
    this.last = target; // so commit() sees nothing new
    this.lastEdit = { key: "", time: 0 };
    this.device?.uploadPatchToCurrentPatch(P.fromBytes(target));
    this.commit("history");
  }

  // ---- editing the current preset ----

  setParameter(slot: number, index: number, value: number) {
    if (this.busy) return;
    this.ownEdit(`param ${slot} ${index}`, () => this.device?.setEffectParameterForCurrentPatch(slot, index + 2, value));
  }
  toggleEffect(slot: number) {
    const effect = this.patch?.effectSettings?.[slot];
    if (effect && !this.busy) this.ownEdit(`toggle ${slot} ${Date.now()}`, () => this.device?.setEffectParameterForCurrentPatch(slot, 0, effect.enabled ? 0 : 1));
  }
  /** Any edit that changes more than one value: sends the whole preset. */
  edit(key: string, make: (patch: ZoomPatch) => ZoomPatch, select?: number) {
    if (!this.patch || this.busy) return;
    try {
      const next = make(this.patch);
      if (select !== undefined) this.effectSlot = select;
      this.ownEdit(key, () => this.device?.uploadPatchToCurrentPatch(next));
    } catch (e) { this.toast((e as Error).message, "error"); }
  }
  rename(name: string) { this.edit("name", p => P.edited(p, c => { c.name = P.cleanName(name).trim() || "Untitled"; })); }
  setTempo(bpm: number) { this.edit("tempo", p => P.edited(p, c => { c.tempo = Math.min(250, Math.max(40, Math.round(bpm))); })); }

  private ownKey: string | undefined;
  /** The driver reports our own edits through the same events as the pedal's, so mark them. */
  private ownEdit(key: string, send: () => void) {
    this.ownKey = key;
    try { send(); this.commit(key); } finally { this.ownKey = undefined; }
  }

  selectEffect(slot: number) {
    this.effectSlot = slot;
    if (!this.busy) this.device?.setCurrentEffectSlot(slot);
    this.change();
  }

  selectPreset(slot: number) {
    if (this.busy || slot === this.slot) return;
    this.device?.setCurrentMemorySlot(slot);
  }

  // ---- preset memory ----

  async save(): Promise<boolean> {
    if (!this.patch) return false;
    const ok = await this.write([{ slot: this.slot, bytes: P.toBytes(this.patch) }], "Saving preset", false);
    if (ok) this.toast(`Saved to ${label(this.slot)}`);
    return ok;
  }

  /** Puts the stored version back on the pedal. */
  revert() {
    const stored = this.presets[this.slot];
    if (stored) this.edit("revert", () => P.fromBytes(P.toBytes(stored)));
  }

  /** Writes presets, reading each one back to be sure it arrived. Stops at the first failure. */
  async write(items: { slot: number; bytes: Bytes }[], what: string, restorePoint = true): Promise<boolean> {
    const device = this.device;
    if (!device || this.busy || items.length === 0) return false;
    if (restorePoint) this.keepRestorePoint(`Before: ${what.toLowerCase()}`);
    this.busy = what;
    this.change();
    let done = 0;
    try {
      for (const { slot, bytes } of items) {
        this.busy = items.length > 1 ? `${what} (${done + 1} of ${items.length})` : what;
        this.change();
        await this.writeOne(device, slot, bytes);
        if (restorePoint && slot === this.slot) {
          device.uploadPatchToCurrentPatch(P.fromBytes(bytes)); // what you hear follows what is stored
          this.presetSwitched();
        }
        done++;
      }
      return true;
    } catch (e) {
      const rest = items.length > 1 ? ` ${done} of ${items.length} presets were written.` : "";
      if (this.device === device) this.toast(`${(e as Error).message}${rest}`, "error");
      return false;
    } finally {
      if (this.device === device) this.busy = undefined;
      this.change();
    }
  }

  private async writeOne(device: ZoomDevice, slot: number, bytes: Bytes) {
    const wanted = P.fromBytes(bytes);
    const sent = await device.uploadPatchToMemorySlot(P.fromBytes(bytes), slot);
    let stored: ZoomPatch | undefined;
    for (let attempt = 0; sent && attempt < 3; attempt++) {
      stored = await device.downloadPatchFromMemorySlot(slot);
      if (stored && P.structure(stored) === P.structure(wanted)) {
        if (P.signature(stored) !== P.signature(wanted))
          this.toast(`${label(slot)} was saved, but the pedal adjusted some of its settings.`, "error");
        return;
      }
      await sleepForAWhile(150);
    }
    throw new Error(stored ? `The pedal did not store "${P.nameOf(wanted)}" in ${label(slot)}.` : `The pedal did not answer while saving to ${label(slot)}.`);
  }

  async copyTo(from: number, to: number) {
    if (await this.write([{ slot: to, bytes: P.toBytes(this.presets[from]) }], `Copying to ${label(to)}`))
      this.toast(`Copied to ${label(to)}`);
  }
  async swap(a: number, b: number) {
    if (await this.write([{ slot: a, bytes: P.toBytes(this.presets[b]) }, { slot: b, bytes: P.toBytes(this.presets[a]) }], "Swapping presets"))
      this.toast(`Swapped ${label(a)} and ${label(b)}`);
  }
  async clear(slot: number) {
    const target = this.presets[slot].target ?? undefined;
    if (await this.write([{ slot, bytes: P.toBytes(P.emptyPreset(target)) }], `Clearing ${label(slot)}`))
      this.toast(`Cleared ${label(slot)}. The old preset is in Restore points.`);
  }

  private keepRestorePoint(reason: string) {
    if (this.demo) return;
    if (!addRestorePoint(reason, this.presets.map(p => P.encode(P.toBytes(p)))))
      this.toast("Could not store a restore point in this browser. Use Back up to keep a copy.", "error");
  }
}

export const slotNumber = (slot: number) => String(slot + 1).padStart(3, "0");
const label = (slot: number) => `preset ${slotNumber(slot)}`;

export const session = new Session();
