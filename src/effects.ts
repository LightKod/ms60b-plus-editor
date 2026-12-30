// What the editor knows about the MS-60B+ effects: names, categories, parameters.
import raw from "./data/ms60bp.json";
import { ZoomDevice, type EffectIDMap, type EffectParameterMap, type ParameterValueMap } from "./vendor/zoom-explorer/ZoomDevice.js";
import { addThruEffectToMap, extendMapWithMaxNumericalValueIndex } from "./vendor/zoom-explorer/ZoomEffectMaps.js";

export const PEDAL = "MS-60B+";
export const MAX_EFFECTS = 6;

export const effectMap: EffectIDMap = new Map(
  Object.entries(raw as unknown as Record<string, EffectParameterMap>).map(([id, effect]) => [parseInt(id, 16), effect]));
addThruEffectToMap(effectMap);
extendMapWithMaxNumericalValueIndex(effectMap);
ZoomDevice.setEffectIDMap([PEDAL], effectMap);

const THRU = 0;
const BPM = 0x07000ff0;
const LINE_SELECTOR = 0x09000f00;

export type Category = { id: number; name: string; color: string };

// Colours follow the pedal, whose backlight changes with the effect category.
export const categories: Category[] = [
  { id: 0x01, name: "Dynamics", color: "#c8b4d7" },
  { id: 0x02, name: "Filter & EQ", color: "#ffd9a8" },
  { id: 0x03, name: "Drive", color: "#f7b1a9" },
  { id: 0x04, name: "Preamp", color: "#f59a8f" },
  { id: 0x05, name: "Bass amp", color: "#ec8577" },
  { id: 0x06, name: "Modulation", color: "#9fe6e8" },
  { id: 0x07, name: "Pitch", color: "#7fd3d9" },
  { id: 0x08, name: "Synth", color: "#a5bbe1" },
  { id: 0x09, name: "Special FX", color: "#e8e08e" },
  { id: 0x0a, name: "Delay", color: "#8fb0ea" },
  { id: 0x0b, name: "Reverb", color: "#a3d39a" },
];
const noCategory: Category = { id: 0, name: "Empty", color: "#cfcac4" };

export function categoryOf(id: number): Category {
  const group = id === BPM ? 0x09 : id >>> 24;
  return categories.find(c => c.id === group) ?? noCategory;
}

// [readable name, plain description]
const friendly: Record<string, [string, string]> = {
  "DYN Comp": ["Dyna Comp", "Simple, squashy pedal compressor"],
  "BlackOpt": ["Black Optical Comp", "Smooth optical compressor"],
  "OptComp": ["Optical Comp", "Gentle, musical compression"],
  "DualComp": ["Dual-Band Comp", "Compresses lows and highs separately"],
  "MB Comp": ["Multiband Comp", "Separate control over frequency bands"],
  "Glam Comp": ["Glam Comp", "Strong, colourful compression"],
  "160 Comp": ["160 Comp", "Punchy studio compressor"],
  "1176 LMT": ["1176 Limiter", "Fast studio limiter"],
  "ZNR": ["Noise Reduction", "Cuts hum and hiss when you stop playing"],
  "SlowATTCK": ["Slow Attack", "Fades each note in like a volume swell"],
  "BassA-Wah": ["Bass Auto Wah", "Wah that follows how hard you play"],
  "EnvFilter": ["Envelope Filter", "Funky quack that follows your picking"],
  "A-Filter": ["Auto Filter", "Resonant filter that follows your picking"],
  "Z TronFLT": ["Tron Filter", "Vocal envelope filter for funk"],
  "Bass Cry": ["Bass Cry", "Talk-style resonant filter"],
  "EG Filter": ["Envelope Generator Filter", "Filter with its own attack and release shape"],
  "SeqFLTR": ["Sequenced Filter", "Rhythmic filter pattern"],
  "BassGEQ": ["Bass Graphic EQ", "Boost or cut bass-friendly frequency bands"],
  "St Ba GEQ": ["Stereo Graphic EQ", "Stereo graphic EQ for bass"],
  "BassPEQ": ["Parametric EQ", "Precise boost or cut at one frequency"],
  "Low EQ": ["Low EQ", "Shape or roll off the low end"],
  "High EQ": ["High EQ", "Shape or roll off the top end"],
  "Splitter": ["Band Splitter", "Mix low and high bands separately"],
  "Exciter": ["Exciter", "Adds presence and definition"],
  "EP Drive": ["EP Drive", "Tape-echo preamp style boost"],
  "RC Drive": ["RC Drive", "Clean boost to light drive"],
  "BassTsDRV": ["Bass Tube Drive", "Mid-focused overdrive with bass kept in"],
  "Bass OD": ["Bass Overdrive", "Overdrive voiced for bass"],
  "BlueB DRV": ["Blue Drive", "Bluesy, touch-sensitive overdrive"],
  "Dark OD": ["Dark Overdrive", "Thick, dark overdrive"],
  "SqueakDST": ["Squeak Distortion", "Hard-edged, biting distortion"],
  "VooDoo-B": ["VooDoo Bass", "Aggressive bass distortion"],
  "BassOctFZ": ["Bass Octave Fuzz", "Fuzz with an added octave"],
  "NYC Muff": ["NYC Muff", "Big, sustaining fuzz"],
  "BaFzSmile": ["Bass Fuzz Smile", "Vintage round fuzz"],
  "BassMetal": ["Bass Metal", "High-gain distortion"],
  "TS+Boost": ["Tube Drive + Boost", "Overdrive and boost in either order"],
  "Bass DRV": ["Bass Driver", "Driver DI-style preamp"],
  "D.I Plus": ["D.I Plus", "DI preamp with clean and distorted channels"],
  "Dark Pre": ["Dark Preamp", "Modern, heavy preamp"],
  "Clear DRV": ["Clear Drive", "Clear preamp with blendable drive"],
  "1073 Pre": ["1073 Preamp", "Studio console preamp and EQ"],
  "SolidPre": ["Solid Preamp", "Clean preamp with flexible EQ"],
  "DI-5 Pre": ["DI-5 Preamp", "Simple active DI"],
  "SB Preamp": ["SB Preamp", "Active on-board bass preamp"],
  "BBB Pre": ["BBB Preamp", "Acoustic and bass DI preamp"],
  "SpLoPre": ["Split-Low Preamp", "Drives highs while keeping lows clean"],
  "DjentPre": ["Djent Preamp", "Tight, modern high-gain preamp"],
  "FlipTop": ["Flip-Top", "Warm vintage studio combo"],
  "AMPG SVT": ["Ampeg SVT", "Classic big rock tube stack"],
  "AG 750": ["AG 750", "Deep, warm modern head"],
  "SMR400": ["SMR 400", "Bright, hi-fi slap tone"],
  "EBH360": ["EBH 360", "Clean, modern head"],
  "MiniMarkB": ["Mini Mark B", "Compact modern combo"],
  "TE400SMX": ["TE 400 SMX", "Punchy British solid-state head"],
  "B-MAN100": ["B-Man 100", "Vintage American tube head"],
  "AC 370": ["AC 370", "Vintage solid-state power"],
  "SUN CB": ["Sun CB", "Loud, raw vintage solid-state"],
  "MONOTONE": ["Monotone", "Round jazz combo"],
  "CloneCho": ["Clone Chorus", "Lush analog-style chorus"],
  "ChorusOne": ["Chorus One", "Simple vintage chorus"],
  "TriChorus": ["Tri Chorus", "Wide three-voice chorus"],
  "BassStCho": ["Bass Stereo Chorus", "Stereo chorus that keeps the lows solid"],
  "BaVinFLNG": ["Bass Vintage Flanger", "Vintage flanger with low cut"],
  "Kick FLNG": ["Kick Flanger", "Flanger sweep triggered by footswitch"],
  "Ba Detune": ["Bass Detune", "Subtle pitch doubling"],
  "Tremolo": ["Tremolo", "Pulsing volume"],
  "Phaser": ["Phaser", "Swirling phase sweep"],
  "BassPhase": ["Bass Phaser", "Phaser voiced for bass"],
  "TheVibe": ["The Vibe", "Rotating-speaker style vibe"],
  "BaOctaver": ["Bass Octaver", "Adds an octave below"],
  "Ba AnaOct": ["Analog Octaver", "Analog-style octaves below"],
  "PolyOct": ["Poly Octave", "Octaves that work on chords"],
  "BaMnPitch": ["Bass Pitch Shifter", "Pitch shift for single notes"],
  "HPS": ["Harmonized Pitch Shifter", "Harmony in a chosen key"],
  "PolyShift": ["Poly Shift", "Pitch shift that works on chords"],
  "BassSynth": ["Bass Synth", "Synth bass that follows your notes"],
  "Z-Synth": ["Z-Synth", "Saw or square wave synth"],
  "BaTalkSyn": ["Bass Talk Synth", "Vowel-like talking synth"],
  "LoopRoll": ["Loop Roll", "Stutters what you just played"],
  "PH+Dist": ["Phaser + Distortion", "Phaser and distortion together"],
  "Fretless": ["Fretless", "Fretless-style tone on a fretted bass"],
  "Bomber": ["Bomber", "Explosion sound on trigger"],
  "LineSel": ["Line Selector", "Route the signal to effects or straight out"],
  "BPM": ["BPM / Tap Tempo", "Tap the footswitch to set tempo"],
  "Delay": ["Digital Delay", "Clean, long delay"],
  "AnalogDly": ["Analog Delay", "Warm delay"],
  "TapeEcho": ["Tape Echo", "Tape-style echo"],
  "DualDelay": ["Dual Delay", "Two delays with independent times"],
  "ReverseDL": ["Reverse Delay", "Plays your notes backwards"],
  "ModDelay": ["Mod Delay", "Delay with chorus on the repeats"],
  "HoldDelay": ["Hold Delay", "Delay you can hold with the footswitch"],
  "RoomREV": ["Room Reverb", "Natural room"],
  "BrghtRoom": ["Bright Room", "Room with extra sparkle"],
  "SpringREV": ["Spring Reverb", "Amp-style spring"],
  "Hall REV": ["Hall Reverb", "Large concert hall"],
  "BrghtHall": ["Bright Hall", "Hall with extra sparkle"],
  "AirReverb": ["Air Reverb", "Sense of space around the note"],
  "THRU": ["Empty", "Passes the sound through"],
};

export type EffectInfo = { id: number; pedalName: string; name: string; hint: string; category: Category };

export function effectInfo(id: number): EffectInfo {
  const pedalName = effectMap.get(id)?.name.trim();
  if (pedalName === undefined)
    return { id, pedalName: "?", name: "Unknown effect", hint: `ID ${id.toString(16).padStart(8, "0")}`, category: noCategory };
  const [name, hint] = friendly[pedalName] ?? [pedalName, ""];
  return { id, pedalName, name, hint, category: categoryOf(id) };
}

export const allEffects: EffectInfo[] = [...effectMap.keys()].filter(id => id !== THRU).map(effectInfo);

const labels: Record<string, string> = {
  VOL: "Volume", Vol: "Volume", FREQ: "Frequency", FREQ1: "Freq 1", FREQ2: "Freq 2", RESO: "Resonance", THRSHLD: "Threshold",
  PRESENC: "Presence", "MID-FREQ": "Mid freq", MID: "Mid", "Lo-MID": "Low mid", "Hi-MID": "High mid", "Bass-F": "Bass freq",
  "MID-F": "Mid freq", "TRBL-F": "Treble freq", HARMNIC: "Harmonics", CHANNEL: "Channel", CHARA: "Character", SUB: "Sub",
  LoTHR: "Low thresh", HiTHR: "High thresh", LoComp: "Low comp", HiComp: "High comp", Lo: "Low", Hi: "High", LoCut: "Low cut",
  HiCut: "High cut", "Lo-FREQ": "Low freq", "Hi-FREQ": "High freq", LoType: "Low type", HiBoost: "High boost", "ON/OFF": "Footswitch",
  "Pre DLY": "Pre-delay", "PRE DLY": "Pre-delay", Cent: "Cents", Oct: "Octave", OCT1: "1 oct down", OCT2: "2 oct down", MOD: "Mod",
  "EFX LVL": "Effect level", "OUT LVL": "Output level", "REP A": "Repeat A", "REP B": "Repeat B", TimeA: "Time A", TimeB: "Time B",
  DlyMx: "Delay mix", "HI-DMP": "High damp", "P-P": "Ping-pong", "Reset-F": "Reset freq",
};
// OCT1/OCT2 differ in meaning between octavers, so keep the pedal's own words for them.
labels.OCT1 = "Octave 1";
labels.OCT2 = "Octave 2";

export type Param = { index: number; label: string; map: ParameterValueMap };

/** Parameters worth showing. "Hidden-n" ones are internal to the pedal. */
export function paramsOf(id: number): Param[] {
  return (effectMap.get(id)?.parameters ?? [])
    .map((map, index) => ({ index, label: labels[map.name.trim()] ?? map.name.trim(), map }))
    .filter(p => !p.map.name.startsWith("Hidden"));
}

const NOTES: Record<string, string> = { "119138": "1/32", "119137": "1/16", "119136": "1/8", "119135": "1/4", "119134": "1/2" };

/** "&#119136;." -> "1/8 dotted" and so on. Other values are only trimmed. */
export function valueText(map: ParameterValueMap, value: number): string {
  const text = map.values[value]?.trim();
  if (text === undefined) return String(value);
  const note = /^&#(\d+);(.*)$/.exec(text);
  if (!note) return text;
  const tail = note[2].trim();
  const suffix = tail === "." ? " dotted" : tail === "3" ? " triplet" : tail.startsWith("x") ? ` × ${tail.slice(1)}` : tail;
  return (NOTES[note[1]] ?? "?") + suffix;
}

/** Index of the value closest to what was typed, or undefined if nothing fits. */
export function parseValue(map: ParameterValueMap, text: string): number | undefined {
  const wanted = text.trim().toLowerCase();
  if (wanted === "") return undefined;
  const exact = map.values.findIndex((_, i) => valueText(map, i).toLowerCase() === wanted);
  if (exact >= 0) return exact;
  // Compare in one unit, so 1200 and 1.2k both find "1.2kHz".
  const number = (s: string) => {
    const m = /^([+-]?\d*\.?\d+)\s*(k?)\s*(?:hz|ms|%|db)?$/i.exec(s.trim());
    return m ? parseFloat(m[1]) * (m[2] ? 1000 : 1) : NaN;
  };
  const target = number(wanted);
  if (Number.isNaN(target)) return undefined;
  let best: number | undefined, distance = Infinity;
  map.values.forEach((v, i) => {
    const d = Math.abs(number(v) - target);
    if (d < distance) { distance = d; best = i; }
  });
  return best;
}

/** The pedal allows one bass amp, one line selector and one BPM module per preset. */
export function conflictsWith(id: number, others: number[]): string | undefined {
  if (id >>> 24 === 0x05 && others.some(o => o >>> 24 === 0x05)) return "Only one bass amp per preset";
  if (id === LINE_SELECTOR && others.includes(id)) return "Only one line selector per preset";
  if (id === BPM && others.includes(id)) return "Only one BPM module per preset";
  return undefined;
}
