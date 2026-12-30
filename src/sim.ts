// A pretend MS-60B+ behind the same MIDI interface as the real one. Used by demo mode and tests.
// It follows the protocol notes in the zoom-explorer README; it is not a recording of a real pedal.
import { MIDIProxy, type ConnectionListenerType, type DeviceInfo, type ListenerType } from "./vendor/zoom-explorer/midiproxy.js";
import { crc32, eight2seven, hexStringToUint8Array, partialArrayMatch, seven2eight } from "./vendor/zoom-explorer/tools.js";
import { addEffect, edited, effectsOf, emptyPreset, fromBytes, toBytes, type Bytes } from "./patch";
import { allEffects } from "./effects";

const ID = 0x6e;
const LENGTH = 848;
const PER_BANK = 10;
const hex = hexStringToUint8Array;

export class SimulatedPedal extends MIDIProxy {
  readonly memory: Bytes[];
  current: Bytes;
  slot = 0;
  /** Like the real pedal's AUTO SAVE, which is on from the factory. */
  autoSave = true;
  autoSaveDelay = 1500;
  /** Test hook: acknowledge writes but do not store them. */
  loseWrites = false;
  /** Test hook: each entry leaves one request for that slot unanswered. */
  ignoreOnce: number[] = [];

  private listeners: ListenerType[] = [];
  private connectionListeners: ConnectionListenerType[] = [];
  private open = false;
  private connected = true;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    super();
    this.memory = demoPresets();
    this.current = this.memory[0].slice();
  }

  private info(): DeviceInfo {
    return { id: "sim", name: "MS-60B+ (simulated)", state: this.connected ? "connected" : "disconnected", connection: this.open ? "open" : "closed" };
  }
  private ports() { return new Map(this.connected ? [["sim", this.info()]] : []); }
  get inputs() { return this.ports(); }
  get outputs() { return this.ports(); }
  async enable() { this.enabled = true; return true; }
  isOutputConnected() { return this.connected; }
  isInputConnected() { return this.connected; }
  async openInput(id: string) { this.open = true; return id; }
  async openOutput(id: string) { this.open = true; return id; }
  async closeInput(id: string) { this.open = false; this.listeners = []; return id; }
  async closeOutput(id: string) { this.open = false; return id; }
  async closeAllInputs() { this.open = false; }
  async closeAllOutputs() { this.open = false; }
  getInputInfo() { return this.info(); }
  getOutputInfo() { return this.info(); }
  addListener(_: string, l: ListenerType) { this.listeners.push(l); }
  removeListener(_: string, l: ListenerType) { this.listeners = this.listeners.filter(x => x !== l); }
  addConnectionListener(l: ConnectionListenerType) { this.connectionListeners.push(l); }
  removeConnectionListener(l: ConnectionListenerType) { this.connectionListeners = this.connectionListeners.filter(x => x !== l); }

  unplug() {
    this.connected = this.open = false;
    clearTimeout(this.saveTimer);
    for (const l of this.connectionListeners) l("sim", "input", "disconnected");
  }

  send(_: string, message: number[] | Uint8Array): void {
    const m = Uint8Array.from(message);
    if (m[0] === 0xf0 && m[1] === 0x7e) return this.emit(hex("F0 7E 00 06 02 52 6E 00 27 00 31 2E 31 30 F7"));
    if ((m[0] & 0xf0) === 0xb0) { if (m[1] === 0x20) this.bank = m[2]; return; }
    if ((m[0] & 0xf0) === 0xc0) return this.select(this.bank * PER_BANK + m[1]);
    if (m[0] !== 0xf0 || m[1] !== 0x52 || m[3] !== ID) return;
    const is = (command: string) => partialArrayMatch(m, hex(command), 4);

    if (is("64 13")) this.reply(this.dump(this.current, "64 12 01", []));
    else if (is("64 20 00")) this.editParameter(m);
    else if (is("44")) this.reply(hex("43 64 00 50 06 64 00 0A 00 02 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00"));
    else if (is("46 00 00")) {
      const slot = m[7] * PER_BANK + m[9];
      const ignored = this.ignoreOnce.indexOf(slot);
      if (ignored >= 0) this.ignoreOnce.splice(ignored, 1);
      else this.sendMemory(slot);
    }
    else if (is("45 00 00")) {
      const slot = m[7] * PER_BANK + m[9];
      if (!this.loseWrites) this.memory[slot] = trim(seven2eight(m, 13, m.length - 7));
      this.reply(hex("00 00"));
    }
    else if (is("28")) { this.current = trim(seven2eight(m, 5, m.length - 2)); this.scheduleAutoSave(); }
    else if (is("33")) this.announceSlot();
    else if (is("05") || is("50") || is("51")) this.reply(hex("00 00"));
  }

  private bank = 0;

  /** The player steps to another preset with the pedal's own buttons. */
  select(slot: number) {
    if (slot >= this.memory.length) return;
    clearTimeout(this.saveTimer);
    this.slot = slot;
    this.bank = Math.floor(slot / PER_BANK);
    this.current = this.memory[slot].slice();
    this.announceSlot();
  }

  /** The player turns a knob on the pedal. */
  turnKnob(effect: number, parameter: number, value: number) {
    this.setParameter(effect, parameter, value);
    this.emit(Uint8Array.of(0xf0, 0x52, 0, ID, 0x64, 0x20, 0, effect, parameter + 2, value & 127, value >> 7, 0, 0, 0, 0xf7));
  }

  private announceSlot() {
    this.emit(Uint8Array.of(0xb0, 0, 0));
    this.emit(Uint8Array.of(0xb0, 0x20, Math.floor(this.slot / PER_BANK)));
    this.emit(Uint8Array.of(0xc0, this.slot % PER_BANK));
  }

  private editParameter(m: Uint8Array) {
    const value = m[9] + (m[10] << 7);
    if (m[7] < 6) {
      if (m[8] === 0) this.update(p => { effectsOf(p)[m[7]].enabled = value === 1; });
      else this.setParameter(m[7], m[8] - 2, value);
    }
    const accepted = m.slice(4, -1);
    accepted[2] = 1;
    this.reply(accepted);
  }
  private setParameter(effect: number, parameter: number, value: number) {
    this.update(p => { effectsOf(p)[effect].parameters[parameter] = value; });
  }
  private update(edit: Parameters<typeof edited>[1]) {
    this.current = toBytes(edited(fromBytes(this.current), edit));
    this.scheduleAutoSave();
  }

  private scheduleAutoSave() {
    clearTimeout(this.saveTimer);
    if (!this.autoSave) return;
    this.saveTimer = setTimeout(() => { this.memory[this.slot] = this.current.slice(); this.sendMemory(this.slot); }, this.autoSaveDelay);
  }

  private sendMemory(slot: number) {
    if (this.memory[slot]) this.reply(this.dump(this.memory[slot], "45 00 00", [Math.floor(slot / PER_BANK), 0, slot % PER_BANK, 0]));
    else this.reply(hex("00 0A"));
  }
  private dump(patch: Bytes, command: string, header: number[]): Uint8Array {
    const data = new Uint8Array(LENGTH);
    data.set(patch);
    const crc = crc32(data, 0, data.length - 1) ^ 0xffffffff;
    return Uint8Array.from([...hex(command), ...header, LENGTH & 127, LENGTH >> 7, ...eight2seven(data),
      crc & 127, (crc >> 7) & 127, (crc >> 14) & 127, (crc >> 21) & 127, (crc >> 28) & 15]);
  }
  private reply(body: Uint8Array) { this.emit(Uint8Array.from([0xf0, 0x52, 0, ID, ...body, 0xf7])); }
  private emit(data: Uint8Array) {
    void Promise.resolve().then(() => { if (this.connected) for (const l of [...this.listeners]) l("sim", data, performance.now()); });
  }
}

/** Drops the padding after the preset. */
function trim(data: Uint8Array): Bytes {
  return data.slice(0, data[4] | (data[5] << 8));
}

function demoPresets(): Bytes[] {
  const make = (name: string, tempo: number, ...effects: string[]): Bytes => {
    let p = emptyPreset();
    effects.forEach((e, slot) => { p = addEffect(p, slot, allEffects.find(x => x.pedalName === e)!.id); });
    return toBytes(edited(p, c => { c.name = name; c.tempo = tempo; c.currentEffectSlot = 0; }));
  };
  const presets = [
    make("Motown Fingers", 104, "OptComp", "FlipTop", "RoomREV"),
    make("Rock Stack", 128, "160 Comp", "BassTsDRV", "AMPG SVT"),
    make("Funk Quack", 110, "DYN Comp", "Z TronFLT", "Bass DRV"),
    make("Slap Bright", 118, "DualComp", "BassGEQ", "SMR400", "BassStCho"),
    make("Doom Fuzz", 70, "ZNR", "NYC Muff", "SUN CB"),
    make("Synth Lead", 124, "BassSynth", "ModDelay", "Hall REV"),
    make("Octave Dub", 76, "BaOctaver", "OptComp", "TapeEcho", "SpringREV"),
    make("Everything On", 120, "ZNR", "1176 LMT", "Bass OD", "AG 750", "TheVibe", "AnalogDly"),
  ];
  const blank = toBytes(emptyPreset());
  return Array.from({ length: 100 }, (_, i) => presets[i] ?? blank.slice());
}
