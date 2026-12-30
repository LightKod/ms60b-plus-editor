import { session } from "../session";
import { readFile, type ImportResult } from "../patch";

export function download(name: string, content: string | Uint8Array) {
  const url = URL.createObjectURL(new Blob([content as BlobPart]));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function readFiles(files: Iterable<File>): Promise<ImportResult> {
  const all: ImportResult = { presets: [], errors: [] };
  for (const file of files) {
    const { presets, errors } = readFile(file.name.replace(/(\.60bp)?\.\w+$/, ""), new Uint8Array(await file.arrayBuffer()), session.targets);
    all.presets.push(...presets);
    all.errors.push(...errors);
  }
  return all;
}
