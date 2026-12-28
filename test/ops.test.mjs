// The operator's side: /health, backing up and restoring, and upgrading.
//   npm run test:ops
//
// A backup nobody has restored is a hope, so this is the drill: play a game
// with a handed-in file, back up while the server runs, lose the data, restore
// it with the real scripts, and open the report again. Then the other way data
// gets old: a database from the first version, opened by this one.
//
// Everything happens in a temporary directory. No quiz file is written.
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { io } from "socket.io-client";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as store from "../lib/db.js";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { version } = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
const PHOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

if (spawnSync("sqlite3", ["--version"]).error) {
  console.error("The backup scripts need the sqlite3 command, and it is not installed.\nOn Debian or Ubuntu: sudo apt install sqlite3");
  process.exit(1);
}

const TMP = mkdtempSync(path.join(os.tmpdir(), "tigerquiz-ops-"));
const BACKUPS = path.join(TMP, "it's backups"); // a quote and a space, as somebody's path will have

const fail = [];
let count = 0;
function check(name, cond, extra = "") {
  count += 1;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${extra ? `  (${extra})` : ""}`);
  if (!cond) fail.push(name);
}

// ---------- helpers ----------
/** @type {Set<import("node:child_process").ChildProcess>} */
const running = new Set();

/** @returns {Promise<number>} */
const freePort = () => new Promise((resolve, reject) => {
  const probe = createServer();
  probe.on("error", reject);
  probe.listen(0, () => {
    const { port } = /** @type {import("node:net").AddressInfo} */ (probe.address());
    probe.close(() => resolve(port));
  });
});

async function start(dataDir) {
  const port = await freePort();
  const env = { ...process.env, PORT: String(port), TIGERQUIZ_DATA: dataDir, TIGERQUIZ_COMMIT: "abc1234def", TIGERQUIZ_AUTH: "" };
  const proc = spawn(process.execPath, ["server.js"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  running.add(proc);
  proc.stderr.on("data", (d) => process.stderr.write(`[server] ${d}`));
  const log = await /** @type {Promise<string>} */ (new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not start within 15s")), 15000);
    proc.stdout.on("data", (d) => {
      if (String(d).includes("listening")) { clearTimeout(timer); resolve(String(d)); }
    });
    proc.on("exit", (code) => { clearTimeout(timer); reject(new Error(`server exited with ${code}`)); });
  }));
  const url = `http://127.0.0.1:${port}`;
  return {
    url, log,
    json: async (p) => (await fetch(url + p)).json(),
    text: async (p) => (await fetch(url + p)).text(),
    /** SIGKILL is the crash: nothing is checkpointed and the -wal stays behind. */
    stop: (signal = "SIGTERM") => /** @type {Promise<void>} */ (new Promise((resolve) => {
      proc.once("exit", () => { running.delete(proc); resolve(); });
      proc.kill(/** @type {NodeJS.Signals} */ (signal));
    })),
  };
}

function script(name, ...args) {
  const r = spawnSync(path.join(ROOT, "deploy", name), args, { encoding: "utf8" });
  return { ok: r.status === 0, out: `${r.stdout}${r.stderr}`.trim() };
}

const once = (s, ev) => new Promise((r) => s.once(ev, r));
const emit = (s, ev, arg) => /** @type {Promise<any>} */ (new Promise((r) => s.emit(ev, arg, r)));
const mode = (p) => (statSync(p).mode & 0o777).toString(8);
const dbFile = (dir) => path.join(dir, "tigerquiz.db");

/** One quick question answered with a photo, played to the end. Returns the report's id. */
async function playWithPhoto(url) {
  const { key } = await (await fetch(`${url}/api/host-key`)).json();
  const host = io(url), phone = io(url);
  await Promise.all([once(host, "connect"), once(phone, "connect")]);
  const { pin } = await emit(host, "host:create", { quick: true, key });
  const { uploadToken } = await emit(phone, "player:join", { pin, name: "Robin" });
  const up = await (await fetch(`${url}/uploads/${uploadToken}`, {
    method: "POST", body: PHOTO, headers: { "Content-Type": "image/png", "X-File-Name": "working.png" },
  })).json();
  const asked = once(phone, "game:question");
  await emit(host, "host:ask", { type: "file", text: "Show your working", time: 30 });
  await asked;
  const results = once(host, "game:results");
  await emit(phone, "player:answer", { file: up.id, name: up.name, type: up.type });
  await results;
  const ended = once(host, "game:end");
  host.emit("host:finish");
  const { reportId } = await ended;
  host.close();
  phone.close();
  return reportId;
}

/** Whether the report opens and the photo in it is the one handed in. */
async function reportIsWhole(server, id) {
  const report = await server.json(`/api/reports/${id}`);
  const file = report.players?.find((p) => p.name === "Robin")?.answers[0]?.response?.file;
  if (!file) return `no such answer: ${JSON.stringify(report).slice(0, 120)}`;
  const res = await fetch(`${server.url}/api/uploads/${file}`);
  if (res.status !== 200) return `the photo answers ${res.status}`;
  return PHOTO.equals(Buffer.from(await res.arrayBuffer())) ? "" : "the photo is different";
}

// ---------- run ----------
const started = Date.now();
try {
  await testHealth();
  await testDrill();
  await testUpgrade();
} catch (e) {
  console.error("\nthrew:", e);
  fail.push(e.message);
}
for (const proc of running) proc.kill("SIGKILL");
rmSync(TMP, { recursive: true, force: true });
console.log(`\n${count - fail.length}/${count} passed in ${((Date.now() - started) / 1000).toFixed(1)}s`);
if (fail.length) { console.error(`FAILED: ${fail.join(", ")}`); process.exit(1); }

// ---------- suites ----------
async function testHealth() {
  console.log("\n# which version is up, and is it well");
  const server = await start(path.join(TMP, "health"));
  const res = await fetch(`${server.url}/health`);
  const body = await res.json();
  check("health answers without signing in", res.status === 200 && body.ok === true && body.database === true, String(res.status));
  check("it names the version and the commit", body.version === version && body.commit === "abc1234", JSON.stringify(body));
  // the app is on the internet: anything new here should be a decision
  check("it says nothing else", Object.keys(body).sort().join() === "commit,database,ok,uptime,version", Object.keys(body).join());
  check("the startup log names the version", server.log.includes(`tigerquiz ${version} (abc1234)`), server.log.split("\n")[0]);

  // take the reports table away, which the running server cannot survive
  const db = new DatabaseSync(dbFile(path.join(TMP, "health")));
  db.exec("PRAGMA busy_timeout = 5000; ALTER TABLE games RENAME TO gone");
  db.close();
  const sick = await fetch(`${server.url}/health`);
  const told = await sick.text();
  check("health is 503 when the database does not answer", sick.status === 503 && JSON.parse(told).database === false, String(sick.status));
  check("and does not say why", !/games|table|sqlite|error/i.test(told), told);
  await server.stop("SIGKILL");
}

async function testDrill() {
  console.log("\n# back up, lose everything, restore");
  const data = path.join(TMP, "data");
  let server = await start(data);
  const id = await playWithPhoto(server.url);
  check("the report is whole to begin with", (await reportIsWhole(server, id)) === "");

  const backup = script("backup.sh", data, BACKUPS);
  check("a backup can be taken while the server runs", backup.ok, backup.out);
  const today = readdirSync(BACKUPS).find((f) => /^tigerquiz-\d{4}-\d\d-\d\d\.db$/.test(f)) ?? "";
  const saved = path.join(BACKUPS, today);
  const savedFiles = saved.replace(/\.db$/, "-uploads");
  check("it keeps the name it always had", today !== "", readdirSync(BACKUPS).join(" "));
  const photo = path.join(savedFiles, readdirSync(savedFiles, { recursive: true }).map(String).find((f) => f.endsWith(".png")) ?? "no photo");
  check("the handed-in file is in it", existsSync(photo) && readFileSync(photo).equals(PHOTO), photo);
  check("nobody else can read it", mode(saved) === "600" && mode(savedFiles) === "700" && existsSync(photo) && mode(photo) === "600");

  // the backup before an upgrade is often the second one that day
  const later = script("backup.sh", data, BACKUPS);
  check("a second backup on one day keeps both", later.ok && readdirSync(BACKUPS).filter((f) => f.endsWith(".db")).length === 2, later.out);
  check("an unchanged file is stored once", existsSync(photo) && statSync(photo).nlink === 2);
  check("no half-made backup is left behind", !readdirSync(BACKUPS).some((f) => f.startsWith(".")));

  // pruning takes the files with the database
  const old = path.join(BACKUPS, "tigerquiz-2001-01-01");
  writeFileSync(`${old}.db`, "");
  mkdirSync(`${old}-uploads`);
  utimesSync(`${old}.db`, 1e9, 1e9);
  script("backup.sh", data, BACKUPS);
  check("an old backup goes, files and all", !existsSync(`${old}.db`) && !existsSync(`${old}-uploads`) && existsSync(saved));

  const refused = script("restore.sh", saved, data);
  check("a restore is refused while the server runs", !refused.ok && /in use/.test(refused.out), refused.out);
  check("and has touched nothing", (await reportIsWhole(server, id)) === "" && !readdirSync(data).some((f) => f.includes("restore")));

  // Something after the backup, then a crash: the restore must drop the -wal it
  // leaves, and must keep it, since it holds a report the backup does not.
  const lost = await playWithPhoto(server.url);
  await server.stop("SIGKILL");
  check("the crash left a -wal behind", statSync(`${dbFile(data)}-wal`).size > 0);

  const junk = path.join(TMP, "junk.db");
  writeFileSync(junk, "not a database");
  const bad = script("restore.sh", junk, data);
  check("a damaged backup is refused before anything moves", !bad.ok && existsSync(dbFile(data)) && !readdirSync(data).some((f) => f.includes("restore")), bad.out);

  const back = script("restore.sh", saved, data);
  check("it restores once the server is stopped", back.ok, back.out);
  check("no old -wal is left to be replayed", !existsSync(`${dbFile(data)}-wal`) && !existsSync(`${dbFile(data)}-shm`));
  server = await start(data);
  const games = await server.json("/api/reports");
  check("the reports are the ones in the backup", games.length === 1 && games[0].id === id, `${games.length}`);
  const whole = await reportIsWhole(server, id);
  check("the restored report opens with its file", whole === "", whole);
  await server.stop();

  const kept = path.join(data, readdirSync(data).find((f) => f.startsWith("before-restore-")) ?? "nothing kept");
  server = await start(kept);
  const aside = await reportIsWhole(server, lost);
  check("what was there before was kept, whole", aside === "", aside);
  await server.stop();

  // the machine is gone: another path, nothing there
  const fresh = path.join(TMP, "new machine", "data");
  rmSync(data, { recursive: true });
  const moved = script("restore.sh", saved, fresh);
  check("it restores onto an empty machine", moved.ok, moved.out);
  server = await start(fresh);
  const elsewhere = await reportIsWhole(server, id);
  check("the file is found at the new path", elsewhere === "", elsewhere);
  await server.stop();

  // the files go with the report, as the page says they do
  server = await start(fresh);
  const filesOf = path.join(fresh, "uploads", id);
  const before = existsSync(filesOf);
  await fetch(`${server.url}/api/reports/${id}`, { method: "DELETE" });
  check("deleting a report deletes its files", before && !existsSync(filesOf));
  await server.stop();
  script("restore.sh", saved, fresh);

  // a wrecked database cannot say whether it is in use, so somebody has to
  writeFileSync(dbFile(fresh), "wrecked");
  const unsure = script("restore.sh", saved, fresh);
  check("a wrecked database is not replaced on a guess", !unsure.ok && /--server-is-stopped/.test(unsure.out), unsure.out);
  // and a backup from before files were included leaves the ones in place alone
  rmSync(savedFiles, { recursive: true });
  const older = script("restore.sh", saved, fresh, "--server-is-stopped");
  check("a backup without files still restores, and says so", older.ok && /warning/.test(older.out), older.out);
  server = await start(fresh);
  const both = await reportIsWhole(server, id);
  check("and leaves the files that were there", both === "", both);
  await server.stop();
}

async function testUpgrade() {
  console.log("\n# a database from the first version");
  const data = path.join(TMP, "old");
  mkdirSync(data);
  const db = new DatabaseSync(dbFile(data));
  db.exec(readFileSync(path.join(ROOT, "test", "fixtures", "first-version.sql"), "utf8"));
  db.close();

  const server = await start(data);
  const columns = (dir) => {
    const d = new DatabaseSync(dbFile(dir));
    const rows = d.prepare(`SELECT m.name || '.' || c.name AS col FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' ORDER BY 1`).all();
    d.close();
    return rows.map((r) => r.col);
  };
  // Compared with a new database rather than a list, so a column added to
  // CREATE TABLE and forgotten in migrate() fails here.
  store.open(path.join(TMP, "new"));
  store.close();
  const want = columns(path.join(TMP, "new"));
  const got = new Set(columns(data));
  check("it has every column a new one has", want.length > 40 && want.every((c) => got.has(c)), want.filter((c) => !got.has(c)).join());

  const games = await server.json("/api/reports");
  check("the finished game is listed, the abandoned one swept", games.length === 1 && games[0].id === "old-finished", games.map((g) => g.id).join());
  const report = await server.json("/api/reports/old-finished");
  const robin = report.players?.find((p) => p.name === "Robin");
  check("its report opens with its answers", report.questions?.length === 3 && report.players.length === 3
    && robin.score === 1850 && robin.rank === 1 && robin.answers[1].response === "oxygen", JSON.stringify(robin));
  check("the review list still works", report.needsReview?.length === 1 && report.needsReview[0].idx === 0);

  const students = await server.json("/api/students");
  const sam = students.find((s) => s.who === "S-02");
  check("the students list has totals worked out from the old answers", students.length === 3 && sam?.correct === 1 && sam?.scored === 2, JSON.stringify(sam));
  const csv = (await server.text("/api/reports/old-finished/csv")).trim().split("\n");
  check("the CSV has a row per answer", csv.length === 9 && csv.includes(`Sam,S-02,2,800,2,text,What do plants release in daylight?,oxygen,"O2, oxygen",yes,800,2.5`), csv[4]);
  const book = (await server.text("/api/students/csv")).trim().split("\n");
  check("the gradebook works", book.length === 4 && book.some((r) => r.startsWith("S-01,Robin,100,")), book[1]);
  await server.stop();
}
