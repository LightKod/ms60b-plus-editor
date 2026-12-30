# Preset Editor for MS-60B+

An unofficial preset editor and librarian for the Zoom MS-60B+ bass multi-effects pedal.
Edit effect chains on a big screen, move presets between the pedal and files, and back up
the whole pedal. It runs in your browser.

![The editor showing a six-effect preset with the controls of a bass amp](docs/screenshot.jpg)

**Not affiliated with, endorsed by or sponsored by Zoom Corporation.**

## Features

- **Edit live.** Turn knobs, switch effects on and off, drag to reorder, and hear changes on the pedal. Undo and redo included.
- **Find effects easily.** Search and filter by type, with plain names and short descriptions.
- **Import and export.** Save one preset as a `.zptc` file, or the whole pedal as one backup file.
- **Organise.** Copy, swap, clear and search all 100 presets.
- **Safer writing.** Every saved preset is read back to check it. Restore points are made when you connect and before presets are replaced.
- **Private.** Presets go between your browser and your pedal. Nothing is uploaded.

## Use it

You need a computer with Chrome or Edge (Firefox and Safari are not supported), and a USB cable that carries data.

1. Open **<https://lightkod.github.io/ms60b-plus-editor/>**, or [run it yourself](#run-it-yourself).
2. Close other programs that use the pedal, such as Zoom's own app.
3. Connect the pedal by USB, press **Connect pedal**, and allow MIDI access.

No pedal at hand? Press **Try the demo**.

### Before your first edit

> [!IMPORTANT]
> Press **Back up all** and keep the file. This app writes to your pedal and comes with no warranty.
> Its automated tests use a simulated pedal, not real hardware.

- AUTO SAVE is on by default on the pedal, so edits are stored even if you don't press Save.
  Turn it off in the pedal's menu to experiment freely.
- Restore points live in one browser, on one site address. Use **Back up all** for copies you want to keep.
- Very heavy effect chains can show "PROCESS OVERFLOW" on the pedal. The app cannot predict this.

## Files

| Action | File |
|---|---|
| Export | One preset as `.zptc`, the format zoom-explorer uses |
| Back up all | All presets in one `.json` file |
| Import | Either of those, or a zoom-explorer sysex file |

You choose which slot each preset goes to before anything is written.
Presets from the original MS-60B (without the plus) are not compatible.

## Run it yourself

Needs [Node.js](https://nodejs.org) 18 or newer.

```
npm install
npm start
```

Then open http://localhost:5174 in Chrome or Edge. On Windows you can double-click `Start Preset Editor.bat` instead.

## Development

| Command | What it does |
|---|---|
| `npm run type` | Checks types |
| `npm test` | Runs the tests against a simulated pedal |
| `npm run build` | Writes the whole app to `dist/index.html` |

Pushing to `main` runs all three and then publishes to GitHub Pages. For this to work, set
**Settings → Pages → Source** to **GitHub Actions** once.

`src/vendor/zoom-explorer` is upstream code. Its README lists what was changed.

## Credits and license

Built on [zoom-explorer](https://github.com/thammer/zoom-explorer) by Thomas Hammer, which does the hard work
of talking to the pedal.

This project is under the [MIT License](LICENSE). Notices for zoom-explorer and Preact are in
[THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) and in the app under **About**. Keep them when you share a copy.

"Zoom" and "MS-60B+" belong to Zoom Corporation and are used only to say which pedal this works with.
Other product and brand names belong to their owners.
