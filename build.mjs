// Bundles the app into one self-contained dist/index.html.
//   node build.mjs           build
//   node build.mjs --serve   build and serve on http://localhost:5174
//   node build.mjs --test    bundle and run the tests
import * as esbuild from "esbuild";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";

// License texts ship inside the page, so a copy of dist/index.html always carries them.
const legal = (await Promise.all(["LICENSE", "THIRD-PARTY-NOTICES.txt"].map(f => readFile(f, "utf8")))).join("\n\n");
const common = { bundle: true, jsx: "automatic", jsxImportSource: "preact", target: "es2021", logLevel: "info", define: { LEGAL_TEXT: JSON.stringify(legal) } };

if (process.argv.includes("--test")) {
  await esbuild.build({ ...common, entryPoints: ["test/app.test.ts"], platform: "node", format: "esm", outfile: "dist/test.mjs" });
  const run = spawn(process.execPath, ["--test", "dist/test.mjs"], { stdio: "inherit" });
  run.on("exit", code => process.exit(code ?? 1));
} else {
  await build();
  if (process.argv.includes("--serve")) serve();
}

async function build() {
  const result = await esbuild.build({ ...common, entryPoints: ["src/main.tsx"], minify: true, write: false, outdir: "dist" });
  const get = ext => result.outputFiles.find(f => f.path.endsWith(ext)).text;
  const page = (await readFile("src/index.html", "utf8"))
    .replace("/*CSS*/", () => get(".css"))
    .replace("/*JS*/", () => get(".js").replaceAll("</script", "<\\/script"));
  await mkdir("dist", { recursive: true });
  await writeFile("dist/index.html", page);
  console.log("Built dist/index.html");
}

function serve() {
  const port = Number(process.env.PORT ?? 5174);
  const server = createServer(async (_req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(await readFile("dist/index.html"));
  });
  server.on("error", err => {
    console.error(err.code === "EADDRINUSE" ? `Port ${port} is in use. Is Preset Editor already running?` : err);
    process.exit(1);
  });
  // Loopback only: nothing on the network can reach this.
  server.listen(port, "localhost", () => {
    const url = `http://localhost:${port}`;
    console.log(`Preset Editor: ${url}  (Ctrl+C to stop)`);
    if (process.argv.includes("--open") && process.platform === "win32")
      spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" });
  });
}
