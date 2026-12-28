// Runs the TLA+ model checker over specs/, for `npm run specs`.
//
// Needs Java. The checker itself is one file, fetched once and compared with a
// pinned checksum; set TLA2TOOLS to use a copy you already have.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SPECS = path.join(ROOT, "specs");
const VERSION = "1.8.0";
const SHA256 = "660e7b331afbf57249801377f8352d12d953c838bf94e1dedd6b4c42bc6766c8";

async function checker() {
  if (process.env.TLA2TOOLS) return process.env.TLA2TOOLS;
  const dir = path.join(ROOT, "node_modules/.cache/tla");
  const jar = path.join(dir, `tla2tools-${VERSION}.jar`);
  if (existsSync(jar)) return jar;
  console.log(`fetching the TLA+ tools ${VERSION}`);
  const res = await fetch(`https://github.com/tlaplus/tlaplus/releases/download/v${VERSION}/tla2tools.jar`);
  if (!res.ok) throw new Error(`could not fetch the TLA+ tools: ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  const got = createHash("sha256").update(body).digest("hex");
  if (got !== SHA256) throw new Error(`the TLA+ tools are not the file expected: ${got}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(jar, body);
  return jar;
}

if (spawnSync("java", ["-version"]).error) { console.error("The specs need Java (any version from 11)."); process.exit(2); }
const jar = await checker();
const scratch = mkdtempSync(path.join(tmpdir(), "tq-specs-"));

/** Check one spec; resolves to whether it held. */
const run = (name) => new Promise((resolve) => {
  const began = Date.now();
  const p = spawn("java", ["-XX:+UseParallelGC", "-Xmx2g", "-cp", jar, "tlc2.TLC", "-workers", "2",
    "-metadir", path.join(scratch, name), "-config", `${name}.cfg`, `${name}.tla`], { cwd: SPECS });
  let out = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out += d; });
  p.on("close", (code) => {
    const states = out.match(/([\d,]+) distinct states found, 0 states left/)?.[1];
    const held = code === 0 && /No error has been found/.test(out);
    console.log(`${held ? "ok  " : "FAIL"} ${name}: ${held ? `every rule holds in all ${Number(states?.replace(/,/g, "")).toLocaleString("en")} situations` : "see below"} (${Math.round((Date.now() - began) / 1000)}s)`);
    if (!held) console.log(out);
    resolve(held);
  });
});

const names = readdirSync(SPECS).filter((f) => f.endsWith(".cfg")).map((f) => f.slice(0, -4));
const held = await Promise.all(names.map(run));
rmSync(scratch, { recursive: true, force: true });
process.exit(held.every(Boolean) ? 0 : 1);
