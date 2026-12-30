import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { LogLevel, setLogLevel } from "../src/vendor/zoom-explorer/Logger.js";
import { ZoomDevice } from "../src/vendor/zoom-explorer/ZoomDevice.js";
import { allEffects, conflictsWith, effectMap, paramsOf, parseValue, valueText } from "../src/effects";
import * as P from "../src/patch";
import { Session } from "../src/session";
import { SimulatedPedal } from "../src/sim";

setLogLevel(LogLevel.Error);
// Toast timers must not keep the test process alive.
const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((f: () => void, ms?: number) => {
  const timer = realSetTimeout(f, ms);
  if ((ms ?? 0) >= 3000) timer.unref();
  return timer;
}) as typeof setTimeout;
const id = (name: string) => allEffects.find(e => e.pedalName === name)!.id;
const ids = (p: Parameters<typeof P.effectsOf>[0]) => P.effectsOf(p).map(e => e.id);
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const build = (...names: string[]) => names.reduce((p, n, i) => P.addEffect(p, i, id(n)), P.emptyPreset());

async function connected(prepare?: (pedal: SimulatedPedal) => void) {
  const pedal = new SimulatedPedal();
  pedal.autoSave = false;
  prepare?.(pedal);
  const session = new Session();
  await session.connect(pedal, true);
  return { pedal, session };
}

describe("zoom editor", { concurrency: true }, () => {
test("every effect survives a round trip with default and extreme settings", () => {
  for (const effect of allEffects) {
    for (const pick of ["default", "max"] as const) {
      const p = P.edited(P.addEffect(P.emptyPreset(), 0, effect.id), c =>
        effectMap.get(effect.id)!.parameters.forEach((m, i) => { P.effectsOf(c)[0].parameters[i] = m[pick]!; }));
      const back = P.fromBytes(P.toBytes(p));
      assert.equal(back.effectSettings![0].id, effect.id);
      effectMap.get(effect.id)!.parameters.forEach((m, i) => assert.equal(back.effectSettings![0].parameters[i], m[pick], `${effect.pedalName} ${m.name}`));
    }
  }
});

test("chain edits keep IDs and settings in step and never touch the original", () => {
  const start = build("OptComp", "FlipTop", "Delay", "RoomREV");
  const before = P.signature(start);
  const check = (p: typeof start, names: string[]) => {
    assert.deepEqual(ids(p), names.map(id));
    assert.deepEqual([...p.ids!], names.map(id));
    assert.equal(p.numEffects, names.length);
    assert.ok(p.currentEffectSlot < names.length);
  };
  check(P.moveEffect(start, 0, 3), ["FlipTop", "Delay", "RoomREV", "OptComp"]);
  check(P.moveEffect(start, 3, 1), ["OptComp", "RoomREV", "FlipTop", "Delay"]);
  check(P.removeEffect(start, 1), ["OptComp", "Delay", "RoomREV"]);
  check(P.removeEffect(start, 3), ["OptComp", "FlipTop", "Delay"]);
  check(P.addEffect(start, 1, id("Phaser")), ["OptComp", "Phaser", "FlipTop", "Delay", "RoomREV"]);
  check(P.replaceEffect(start, 2, id("TapeEcho")), ["OptComp", "FlipTop", "TapeEcho", "RoomREV"]);
  assert.equal(P.signature(start), before);
  const full = build("OptComp", "FlipTop", "Delay", "RoomREV", "Phaser", "Tremolo");
  assert.throws(() => P.addEffect(full, 0, id("ZNR")), /up to 6/);
  let p = start;
  for (let i = 0; i < 4; i++) p = P.removeEffect(p, 0);
  assert.ok(P.isEmpty(p));
  assert.deepEqual(ids(P.addEffect(p, 0, id("ZNR"))), [id("ZNR")]);
});

test("files: preset, backup, sysex, and bad input", async () => {
  const p = P.edited(build("OptComp", "Delay"), c => { c.name = "Test one"; });
  const single = P.readFile("a", P.toBytes(p));
  assert.equal(P.signature(single.presets[0].patch), P.signature(p));
  assert.equal(single.presets[0].warning, undefined);

  const backup = P.readFile("b", new TextEncoder().encode(P.backupFile([p, P.emptyPreset()])));
  assert.deepEqual(backup.presets.map(x => x.slot), [0, 1]);
  assert.equal(P.signature(backup.presets[0].patch), P.signature(p));

  const { session, pedal } = await connected();
  const sysex: Uint8Array[] = [];
  pedal.addListener("sim", (_d, data) => sysex.push(data));
  pedal.send("sim", [0xf0, 0x52, 0, 0x6e, 0x64, 0x13, 0xf7]);
  await wait(5);
  const fromSysex = P.readFile("c", sysex[0]);
  assert.equal(P.signature(fromSysex.presets[0].patch), P.signature(session.patch!));
  const asText = [...sysex[0]].map(b => b.toString(16).padStart(2, "0")).join(" ");
  assert.equal(P.readFile("d", new TextEncoder().encode(asText)).presets.length, 1);

  for (const bad of ["", "hello", "{", "{}", "f0 52 00 58 28 00 f7", "PTCF"])
    assert.equal(P.readFile("bad", new TextEncoder().encode(bad)).presets.length, 0, bad);
  assert.equal(P.readFile("cut", P.toBytes(p).slice(0, 150)).presets.length, 0);
  const foreign = P.edited(p, c => { c.target = 0x00040000; });
  assert.match(P.readFile("e", P.toBytes(foreign)).presets[0].warning!, /different Zoom pedal/);
});

test("reads all presets, and retries when the pedal misses a request", async () => {
  const { session } = await connected(p => { p.ignoreOnce = [5, 5, 40]; });
  assert.equal(session.status, "ready", session.error);
  assert.equal(session.presets.length, 100);
  assert.equal(P.nameOf(session.patch!), "Motown Fingers");
  await session.disconnect();
});

test("a pedal that does not answer properly gives an error, not a half-working editor", async () => {
  const lostProbe = await connected(p => { p.ignoreOnce = [0]; });
  assert.equal(lostProbe.session.status, "idle");
  assert.ok(lostProbe.session.error);
  const deadSlot = await connected(p => { p.ignoreOnce = [7, 7, 7]; });
  assert.equal(deadSlot.session.status, "idle");
  assert.match(deadSlot.session.error!, /stopped answering/);
});

test("live edits reach the pedal, undo, redo, save", async () => {
  const { session, pedal } = await connected();
  const pedalPatch = () => P.fromBytes(pedal.current);
  const original = P.signature(session.patch!);
  for (const v of [1, 2, 3]) session.setParameter(0, 0, v);
  assert.equal(pedalPatch().effectSettings![0].parameters[0], session.patch!.effectSettings![0].parameters[0]);
  assert.ok(session.dirty);
  session.toggleEffect(1);
  assert.equal(pedalPatch().effectSettings![1].enabled, false);
  session.edit("x", p => P.moveEffect(p, 0, 2), 2);
  session.rename("Renamed");
  session.setTempo(999);
  assert.equal(P.signature(pedalPatch()), P.signature(session.patch!));
  assert.equal(session.patch!.tempo, 250);
  const final = P.signature(session.patch!);
  let steps = 0;
  while (session.canUndo) { session.undo(); steps++; }
  assert.equal(steps, 5); // the knob turn is one step
  assert.equal(P.signature(pedalPatch()), original);
  assert.equal(session.dirty, false);
  while (session.canRedo) session.redo();
  assert.equal(P.signature(pedalPatch()), final);
  assert.ok(await session.save());
  assert.equal(P.signature(P.fromBytes(pedal.memory[0])), final);
  assert.equal(session.dirty, false);
});

test("changes made on the pedal show up and can be undone", async () => {
  const { session, pedal } = await connected();
  const before = session.patch!.effectSettings![0].parameters[1];
  pedal.turnKnob(0, 1, before + 1);
  await wait(5);
  assert.equal(session.patch!.effectSettings![0].parameters[1], before + 1);
  session.undo();
  assert.equal(P.fromBytes(pedal.current).effectSettings![0].parameters[1], before);
  pedal.select(12);
  await wait(5);
  assert.equal(session.slot, 12);
  assert.equal(session.canUndo, false);
});

test("selecting, copying, swapping, clearing", async () => {
  const { session, pedal } = await connected();
  const name = (slot: number) => P.nameOf(P.fromBytes(pedal.memory[slot]));
  session.selectPreset(11);
  await wait(5);
  assert.equal(pedal.slot, 11);
  await session.copyTo(0, 11);
  assert.equal(name(11), "Motown Fingers");
  assert.equal(P.nameOf(P.fromBytes(pedal.current)), "Motown Fingers");
  await session.swap(1, 2);
  assert.deepEqual([name(1), name(2)], ["Funk Quack", "Rock Stack"]);
  await session.clear(1);
  assert.ok(P.isEmpty(session.presets[1]));
});

test("a write the pedal did not keep is reported as a failure", async () => {
  const { session, pedal } = await connected();
  session.rename("Lost");
  pedal.loseWrites = true;
  assert.equal(await session.save(), false);
  assert.match(session.toasts.at(-1)!.text, /did not store/);
  assert.ok(session.dirty);
});

test("auto save on the pedal is noticed, and undo still works", async () => {
  const { session, pedal } = await connected(p => { p.autoSave = true; p.autoSaveDelay = 20; });
  const original = P.signature(session.patch!);
  session.setParameter(0, 0, 1);
  await wait(60);
  assert.ok(session.autoSaves);
  assert.equal(session.dirty, false);
  session.undo();
  await wait(60);
  assert.equal(P.signature(P.fromBytes(pedal.memory[0])), original);
});

test("unplugging returns to the start screen", async () => {
  const { session, pedal } = await connected();
  pedal.unplug();
  await wait(5);
  assert.equal(session.status, "idle");
  assert.match(session.error!, /disconnected/);
});

test("values, typing, and pedal limits", () => {
  const time = paramsOf(id("Delay"))[0].map;
  assert.equal(valueText(time, time.max), "1/4 × 16");
  assert.equal(valueText(time, parseValue(time, "250")!), "250");
  assert.equal(valueText(time, parseValue(time, "1/8 dotted")!), "1/8 dotted");
  assert.equal(parseValue(time, "abc"), undefined);
  const freq = paramsOf(id("DualComp")).find(p => p.map.name === "FREQ")!.map;
  assert.equal(valueText(freq, parseValue(freq, "1200")!), "1.2kHz");
  assert.ok(allEffects.every(e => paramsOf(e.id).every(p => !p.label.startsWith("Hidden"))));
  assert.ok(conflictsWith(id("FlipTop"), [id("SUN CB")]));
  assert.equal(conflictsWith(id("FlipTop"), [id("Delay")]), undefined);
  assert.ok(ZoomDevice.getEffectIDMapForDevice("MS-60B+"));
});
});
