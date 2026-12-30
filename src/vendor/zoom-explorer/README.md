MIDI driver and patch format code from https://github.com/thammer/zoom-explorer
(commit 697d7c4c1ae235eaec53ba96fbcf5d34eaf1002e), MIT licensed, (c) Thomas Hammer. See LICENSE.
`src/data/ms60bp.json` is the same project's effect map for the MS-60B+, minified.

Local change: `ZoomDevice.updatePatchListFromPedal()` reports progress, retries, and returns
false when a slot cannot be read. Everything else is unmodified.

Known trap: `ZoomPatch.clone()` shares `idBuffer` with the original, so structural edits on a
clone can corrupt both. The app never edits clones; it re-parses the bytes (`src/patch.ts`).
