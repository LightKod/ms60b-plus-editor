// Automatic copies of the whole pedal, kept in this browser.
export type RestorePoint = { date: string; reason: string; presets: string[] };

const KEY = "zoom-editor.restore-points";
const LIMIT = 10;

export function restorePoints(): RestorePoint[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

/** Returns false if the browser refused to store it. */
export function addRestorePoint(reason: string, presets: string[]): boolean {
  const list = restorePoints();
  if (list[0] && JSON.stringify(list[0].presets) === JSON.stringify(presets)) return true;
  try {
    localStorage.setItem(KEY, JSON.stringify([{ date: new Date().toISOString(), reason, presets }, ...list].slice(0, LIMIT)));
    return true;
  } catch { return false; }
}
