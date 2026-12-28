// How many phones can one server carry? Story O8 in docs/user-stories.md.
//
//   npm run load-test -- --players 300
//   npm run load-test -- --players 300 --only 3 --silent-drop
//
// Starts its own server on a spare port with a throwaway database, plays four
// scenarios against it, and removes everything again. Every phone here comes
// from one address, as a class behind campus Wi-Fi may.
//
// The phones run in separate processes. In one process their own work would
// queue up and be measured as if the server were slow; the report says how busy
// they were, so a slow generator cannot pass for a slow server.
import { spawn, fork } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { tmpdir, cpus } from "node:os";
import { parseArgs } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { io } from "socket.io-client";

const SELF = fileURLToPath(import.meta.url);
const ROOT = path.dirname(path.dirname(SELF));
const WAIT_MS = 10_000; // a message this late counts as missing
const GOAL_MS = 1000; // O8: results appear within a second

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// The monotonic clock, which every process on the machine shares, so a time
// taken in one can be subtracted from a time taken in another.
const now = () => Number(process.hrtime.bigint()) / 1e6;
// Numbered in consonants: the nickname filter reads digits as letters, and "Student 0455" as a rude word.
const studentName = (i) => `Student ${String(i).padStart(4, "0").replace(/\d/g, (d) => "BDFGHJKLMN"[d])}`;
const studentId = (i) => `u${String(i).padStart(4, "0")}`;

// ---------- the phones, in a child process ----------

/**
 * @typedef {object} Phone
 * @property {number} i
 * @property {string} name
 * @property {import("socket.io-client").Socket} s
 * @property {Map<string, number>} got  when each message first arrived
 * @property {Record<number, number>} sent  the last choice the server accepted, by question
 * @property {number} q
 * @property {number} round  1 once a lecture question is being asked again
 * @property {number | null} score
 * @property {any} rejoined
 * @property {number} rejoinMs
 * @property {number} droppedAt
 * @property {string} [seat]  what gets this phone back to its place after a silent drop
 */

/** One child's share of the class. The parent sends { id, cmd, arg } and gets { id, result } back. */
function phones() {
  /** @type {Phone[]} */
  const all = [];
  let url = "", pin = "", roster = false;
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  let cpu = process.cpuUsage(), elu = performance.eventLoopUtilization();

  const ask = async (p, ev, arg) => {
    try {
      return await p.s.timeout(WAIT_MS).emitWithAck(ev, arg);
    } catch {
      return { ok: false, error: "no reply", lost: true };
    }
  };
  const mark = (p, key) => { if (!p.got.has(key)) p.got.set(key, now()); };
  const credentials = (p, thePin = pin) => ({
    pin: thePin, name: p.name,
    // half the class types a name and half a username, since the server looks those up differently
    ...(roster ? { identifier: p.i % 2 ? p.name : studentId(p.i) } : {}),
  });

  /** Listen for what public/play.js listens for. */
  const listen = (p) => {
    p.s.on("game:question", (q) => { p.q = q.index; mark(p, `question ${q.index}`); });
    p.s.on("game:results", (r) => { p.score = r.score; mark(p, `results ${p.q}`); });
    p.s.on("lecture:phone", (v) => {
      if (v.phase === "question") { p.q = v.question.index; p.round = v.question.revote ? 1 : 0; }
      mark(p, `${v.phase} ${p.q}.${p.round}`);
    });
  };
  const connect = async (p) => {
    p.s = io(url, { forceNew: true });
    listen(p);
    await new Promise((r) => p.s.once("connect", () => r(null)));
  };

  /** Join, and if the wrong-guess limiter says wait, wait and press Join again. */
  const joinUntilIn = async (p) => {
    const t = now();
    const out = { ms: 0, refused: 0, lookupRefused: 0, connect: 0, error: null };
    if (!(await ask(p, "player:lobby", { pin })).ok) out.lookupRefused = 1;
    for (;;) {
      const res = await ask(p, "player:join", credentials(p));
      out.ms = now() - t;
      if (res.ok) { p.seat = res.seat; return out; }
      const seconds = /Too many wrong PINs\. Try again in (\d+)/.exec(res.error)?.[1];
      if (!seconds || out.ms > 60_000) return { ...out, error: res.error };
      out.refused += 1;
      await wait(Number(seconds) * 1000 + Math.random() * 1000);
    }
  };

  const commands = {
    async join(arg) {
      ({ url, pin, roster } = arg);
      const each = arg.numbers.map(async ({ i, mistypes }) => {
        await wait(Math.random() * arg.over);
        /** @type {Phone} */
        const p = { i, name: studentName(i), s: null, got: new Map(), sent: {}, q: -1, round: 0, score: null, rejoined: null, rejoinMs: 0, droppedAt: 0 };
        all.push(p);
        const t = now();
        await connect(p);
        const connected = now() - t;
        if (mistypes) {
          // One wrong digit is charged twice: the page looks a PIN up as soon as
          // it has six digits, and then the student presses Join.
          const wrong = pin.slice(0, 5) + ((Number(pin[5]) + 1) % 10);
          await ask(p, "player:lobby", { pin: wrong });
          await wait(500);
          await ask(p, "player:join", credentials(p, wrong));
          await wait(1500);
        }
        return { ...(await joinUntilIn(p)), connect: connected };
      });
      return Promise.all(each);
    },

    /** When each phone got a message; null for a phone that never did. */
    async arrivals({ key }) {
      const end = now() + WAIT_MS;
      while (now() < end && !all.every((p) => p.got.has(key))) await wait(20);
      return all.map((p) => p.got.get(key) ?? null);
    },

    /** Answer at a random moment. `share` limits it to every other phone, or to those still to answer. */
    async answer({ q, over, share }) {
      const who = all.filter((p) => share === "half" ? p.i % 2 : share === "rest" ? p.sent[q] === undefined : true);
      return Promise.all(who.map((p) => answer(p, q, over)));
    },

    /**
     * Every phone loses its connection at once, comes back by itself, and
     * anybody who had not answered then does.
     */
    async drop({ q, over, silent }) {
      const answers = [];
      await Promise.all(all.map(async (p) => {
        const before = { answered: p.sent[q] !== undefined, score: p.score };
        p.droppedAt = now();
        if (silent) {
          // Wi-Fi that vanishes says no goodbye, so the server still believes in
          // the old connection when the phone returns on a new one.
          p.s.off();
          p.s.io.reconnection(false);
          await wait(500 + Math.random() * 1000);
          await connect(p);
        } else {
          const back = new Promise((r) => p.s.once("connect", () => r(null)));
          p.s.io.engine.close(); // socket.io then reconnects on its own schedule, as in a browser
          await back;
        }
        const res = await ask(p, "player:join", { ...credentials(p), seat: p.seat });
        p.rejoinMs = now() - p.droppedAt;
        const open = res.state === "question" && res.question?.index === q;
        // if the question ended meanwhile, an answer given before the drop has rightly been paid for
        const scoreRight = !open && before.answered ? res.score >= before.score : res.score === before.score;
        p.rejoined = {
          ms: p.rejoinMs, error: res.ok ? null : res.error,
          placeLost: res.ok && (!scoreRight || (open && res.answered !== before.answered)),
          questionGone: res.ok && !open && !before.answered,
        };
        if (res.ok && open && !before.answered) answers.push(await answer(p, q, over));
      }));
      return { rejoined: all.map((p) => p.rejoined), answers };
    },

    async sent() { return all.map((p) => ({ name: p.name, sent: p.sent })); },

    async load() {
      const used = process.cpuUsage(cpu), e = performance.eventLoopUtilization(elu);
      const out = { cpu: (used.user + used.system) / 1e6, busy: e.utilization, lag: lagOf(lag) };
      cpu = process.cpuUsage(); elu = performance.eventLoopUtilization(); lag.reset();
      return out;
    },

    async leave() {
      for (const p of all) p.s?.disconnect();
      all.length = 0;
    },
  };

  async function answer(p, q, over) {
    await wait(Math.random() * over);
    const choice = Math.floor(Math.random() * 4);
    const at = now();
    const res = await ask(p, "player:answer", choice);
    if (res.ok) p.sent[q] = choice;
    return { at, ms: now() - at, error: res.ok ? null : res.error };
  }

  process.on("message", async (/** @type {any} */ { id, cmd, arg }) => {
    try {
      process.send({ id, result: await commands[cmd](arg) });
    } catch (e) {
      process.send({ id, error: e.stack });
    }
  });
  process.on("disconnect", () => process.exit());
}

/** The histogram holds the gaps between 10 ms ticks, so lag is what is over that. */
function lagOf(h) {
  const over = (ns) => Math.max(0, ns / 1e6 - 10);
  return h.count ? { p99: over(h.percentile(99)), max: over(h.max) } : { p99: 0, max: 0 };
}

// ---------- the server ----------

/**
 * Loaded into the server ahead of server.js, so the server's own code does not
 * have to know it is being measured. Sent as text, so it can use nothing from
 * this file.
 */
function probe() {
  const { monitorEventLoopDelay: monitor } = process.getBuiltinModule("node:perf_hooks");
  const h = monitor({ resolution: 10 });
  h.enable();
  let cpu = process.cpuUsage();
  process.on("message", () => {
    const used = process.cpuUsage(cpu);
    const over = (ns) => Math.max(0, ns / 1e6 - 10);
    process.send({
      cpu: (used.user + used.system) / 1e6,
      rss: process.resourceUsage().maxRSS / 1024,
      lag: h.count ? { p99: over(h.percentile(99)), max: over(h.max) } : { p99: 0, max: 0 },
    });
    cpu = process.cpuUsage();
    h.reset();
  });
  // if the load test is killed outright, do not outlive it
  process.on("disconnect", () => process.exit());
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = /** @type {import("node:net").AddressInfo} */ (s.address());
      s.close(() => resolve(port));
    });
  });
}

/** Everything to undo, newest first, however the run ends. */
const undo = [];
async function cleanUp() {
  while (undo.length) {
    try { await undo.pop()(); } catch (e) { console.error(`could not clean up: ${e.message}`); }
  }
}

async function startServer() {
  const data = await mkdtemp(path.join(tmpdir(), "tq-load-"));
  undo.push(() => rm(data, { recursive: true, force: true }));
  const port = await freePort();
  // the point is to test the defaults, not whatever this shell has set
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(TIGERQUIZ_|MAX_ROOMS$|HOST|LECTURE_GRACE)/.test(k)));
  const child = spawn(process.execPath, [
    "--disable-warning=ExperimentalWarning",
    "--import", `data:text/javascript,${encodeURIComponent(`(${probe})()`)}`,
    "server.js",
  ], {
    cwd: ROOT, env: { ...env, HOST: "127.0.0.1", PORT: String(port), TIGERQUIZ_DATA: data },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  undo.push(() => stopChild(child));
  child.stderr.on("data", (d) => process.stderr.write(`[server] ${d}`));
  await /** @type {Promise<void>} */ (new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("server did not start within 15s")), 15000);
    child.once("exit", (code) => { clearTimeout(t); reject(new Error(`server exited with code ${code} before starting`)); });
    child.stdout.on("data", (d) => { if (String(d).includes("listening")) { clearTimeout(t); resolve(); } });
  }));
  const url = `http://127.0.0.1:${port}`;
  return {
    url,
    api: async (p, opts = {}) => {
      const r = await fetch(`${url}/api/${p}`, opts);
      if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
      return r.json();
    },
    /** What the server has used since the last time this was asked. */
    usage: () => /** @type {Promise<any>} */ (new Promise((r) => { child.once("message", r); child.send("usage"); })),
  };
}

function stopChild(child) {
  if (child.exitCode !== null || child.signalCode) return null;
  return new Promise((resolve) => {
    const t = setTimeout(() => child.kill("SIGKILL"), 7000);
    child.once("exit", () => { clearTimeout(t); resolve(null); });
    child.kill("SIGTERM");
  });
}

/** A child holding some of the phones. */
function startPhones() {
  const child = fork(SELF, ["--phones"], { stdio: "inherit" });
  undo.push(() => stopChild(child));
  /** @type {Map<number, { resolve: (v: any) => void, reject: (e: Error) => void }>} */
  const waiting = new Map();
  let n = 0;
  child.on("message", (/** @type {any} */ m) => {
    const w = waiting.get(m.id);
    waiting.delete(m.id);
    if (m.error) w.reject(new Error(m.error)); else w.resolve(m.result);
  });
  child.on("exit", () => { for (const w of waiting.values()) w.reject(new Error("a phone process died")); });
  return (cmd, arg) => /** @type {Promise<any>} */ (new Promise((resolve, reject) => {
    waiting.set(++n, { resolve, reject });
    child.send({ id: n, cmd, arg });
  }));
}

// ---------- the run ----------

async function main() {
  const { values: opt } = parseArgs({
    options: {
      players: { type: "string", default: "300" },
      mistype: { type: "string", default: "4" },
      only: { type: "string", default: "1,2,3,4" },
      "silent-drop": { type: "boolean", default: false },
    },
  });
  const N = Number(opt.players), mistype = Number(opt.mistype);
  if (!Number.isInteger(N) || N < 2 || !(mistype >= 0 && mistype <= 100)) {
    console.error("--players takes a whole number from 2 up, --mistype a percentage");
    process.exit(2);
  }
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, async () => { await cleanUp(); process.exit(130); });

  /** @type {string[]} */
  const failures = [];
  const scenarios = { 1: game, 2: lecture, 3: badMoment, 4: mistypes };
  console.log(`${N} players from one address · ${cpus().length} cores, ${cpus()[0].model} · node ${process.version}`);
  try {
    for (const n of opt.only.split(",")) {
      if (!scenarios[n]) throw new Error(`there is no scenario ${n}`);
      const run = await openRun(N);
      await scenarios[n](run, { mistype, silent: opt["silent-drop"] });
      await run.finish();
      failures.push(...run.problems.map((p) => `scenario ${n}: ${p}`));
      await cleanUp();
    }
  } catch (e) {
    console.error(e);
    failures.push(`stopped: ${e.message}`);
  }
  await cleanUp();
  console.log(failures.length ? `\nFAILED\n  ${failures.join("\n  ")}` : "\nPASSED: no lost answer, missing message or refused join (the wrong-guess limiter aside), and results within a second");
  process.exit(failures.length ? 1 : 0);
}

const at = (sorted, p) => sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)];
const ms = (n) => `${n < 10 ? n.toFixed(1) : Math.round(n)}`.padStart(7);

/** A fresh server and a class of phones, with the helpers a scenario needs. */
async function openRun(N) {
  const server = await startServer();
  const groups = Array.from({ length: Math.min(4, Math.ceil(N / 100)) }, startPhones);
  const each = (cmd, arg) => Promise.all(groups.map((g) => g(cmd, arg)));
  const flat = async (cmd, arg) => (await each(cmd, arg)).flat();
  const host = io(server.url, { forceNew: true });
  undo.push(() => host.disconnect());
  await new Promise((r) => host.once("connect", () => r(null)));
  const tell = async (ev, arg) => {
    const t = now();
    const res = await host.timeout(WAIT_MS).emitWithAck(ev, ...(arg === undefined ? [] : [arg]));
    if (!res.ok) throw new Error(`${ev}: ${res.error}`);
    return { ...res, t };
  };
  /** @type {string[]} */
  const problems = [];
  let created = null, slowest = 0;

  const run = {
    N, problems, each, flat, tell, host, server,
    title(text) {
      console.log(`\n# ${text}`);
      console.log(`  ${"".padEnd(44)}${"p50".padStart(7)}${"p95".padStart(7)}${"max".padStart(7)}  ms`);
    },
    row(label, values) {
      const s = values.filter((v) => v != null).sort((a, b) => a - b);
      if (s.length) console.log(`  ${label.padEnd(44)}${ms(at(s, 0.5))}${ms(at(s, 0.95))}${ms(s.at(-1))}`);
      return s.at(-1) ?? 0;
    },
    /** Count something that must not happen. */
    count(n, what) { if (n) { problems.push(`${n} ${what}`); console.log(`  !! ${n} ${what}`); } },
    errors(list, what) {
      const by = new Map();
      for (const { error } of list) if (error) by.set(error, (by.get(error) ?? 0) + 1);
      for (const [error, n] of by) run.count(n, `${what} ("${error}")`);
    },
    async create(opts) {
      const { key } = await server.api("host-key");
      created = await tell("host:create", { ...opts, key });
      await server.usage(); // starting up is not part of the measurement
      await each("load");
      return created;
    },
    /** Everybody arrives over four seconds. The numbers wrong of them mistype the PIN first. */
    async join({ over = 4000, roster = false, wrong = 0 } = {}) {
      const mistypers = new Set(Array.from({ length: wrong }, (_, k) => Math.floor((k * N) / wrong)));
      const numbers = Array.from({ length: N }, (_, i) => ({ i, mistypes: mistypers.has(i) }));
      const res = (await Promise.all(groups.map((g, k) => g("join", {
        url: server.url, pin: created.pin, over, roster, numbers: numbers.filter((x) => x.i % groups.length === k),
      })))).flat();
      run.errors(res, "joins refused");
      await run.serverLine("joining");
      return res;
    },
    /** Every phone gets this message, timed from `since`. Results are held to O8's second. */
    async arrivals(label, key, since, { results = false } = {}) {
      const got = await flat("arrivals", { key });
      run.count(got.filter((t) => t === null).length, `phones never got: ${label}`);
      const max = run.row(label, got.map((t) => (t === null ? null : t - since)));
      if (!results) return;
      slowest = Math.max(slowest, max);
      run.count(got.filter((t) => t !== null && t - since > GOAL_MS).length, `phones waited over a second: ${label}`);
    },
    async answers(arg) {
      const res = await flat("answer", arg);
      run.errors(res, "answers refused");
      run.row("answer to acknowledgement", res.map((r) => r.ms));
      return Math.max(...res.map((r) => r.at));
    },
    async serverLine(phase) {
      const u = await server.usage();
      console.log(`  server while ${phase}: ${u.cpu.toFixed(2)} s CPU, loop lag p99 ${ms(u.lag.p99).trim()} / max ${ms(u.lag.max).trim()} ms, peak memory ${Math.round(u.rss)} MB`);
    },
    /** What was saved must be what each phone was told had been accepted. */
    async checkReport(id) {
      const report = await server.api(`reports/${id}`);
      const saved = new Map(report.players.map((p) => [p.name, new Map(p.answers.map((a) => [a.idx, a.response]))]));
      let lost = 0, total = 0;
      for (const { name, sent } of await flat("sent")) {
        for (const [q, choice] of Object.entries(sent)) {
          total += 1;
          if (saved.get(name)?.get(Number(q)) !== choice) lost += 1;
        }
      }
      run.count(lost, "accepted answers missing from the report, or different in it");
      run.count(Math.max(0, N - report.players.length), "students missing from the report");
      console.log(`  report: ${total - lost} of ${total} accepted answers, ${report.players.length} of ${N} students`);
    },
    async finish() {
      if (slowest) console.log(`  O8 "results within a second": ${slowest <= GOAL_MS ? "met" : "NOT MET"}, slowest phone ${Math.round(slowest)} ms`);
      const load = await each("load");
      const busy = Math.max(...load.map((l) => l.busy)), lag = Math.max(...load.map((l) => l.lag.p99)), max = Math.max(...load.map((l) => l.lag.max));
      console.log(`  generator: ${groups.length} processes, ${load.reduce((t, l) => t + l.cpu, 0).toFixed(1)} s CPU, busiest ${Math.round(busy * 100)}%, loop lag p99 ${ms(lag).trim()} / max ${ms(max).trim()} ms`);
      if (busy > 0.7 || lag > 50) console.log("  the generator was struggling, so these times are partly its own");
      await each("leave");
    },
  };
  return run;
}

function joinRows(run, res) {
  run.row("page open to connected", res.map((r) => r.connect));
  run.row("right PIN typed to joined", res.map((r) => r.ms));
}

const QUESTION = { type: "choice", text: "Which layer retransmits lost segments?", choices: ["Link", "Network", "Transport", "Application"], answer: 2, time: 60, explanation: "TCP does it, at the transport layer." };

/** Ask one question of a game, and wait for everybody to have it. */
async function askGame(run, q) {
  const { t } = await run.tell("host:ask", QUESTION);
  await run.arrivals("question open to phone", `question ${q}`, t);
}

/** Finish a game. The report is written before the host hears that it ended. */
async function endGame(run) {
  const ended = new Promise((r) => run.host.once("game:end", r));
  run.host.emit("host:finish");
  const end = await Promise.race([ended, wait(WAIT_MS)]);
  if (!end) throw new Error("the game did not end");
  await run.checkReport(end.reportId);
}

async function game(run) {
  run.title(`1. a game: ${run.N} join over 4 s, then answer within 3 s`);
  await run.create({ quick: true });
  joinRows(run, await run.join());
  for (const q of [0, 1]) {
    await askGame(run, q);
    const last = await run.answers({ q, over: 3000 });
    await run.arrivals("last answer to results on phone", `results ${q}`, last, { results: true });
  }
  await run.serverLine("playing two questions");
  await endGame(run);
}

async function lecture(run) {
  run.title(`2. a lecture: ${run.N} on a class list; vote, discuss, vote again, reveal`);
  // class lists are files in the checkout, so this one is named for this process and always removed
  const roster = `load-test-${process.pid}`;
  undo.push(() => rm(path.join(ROOT, "quizzes", "rosters", `${roster}.json`), { force: true }));
  await run.server.api(`roster/${roster}`, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "Load test", students: Array.from({ length: run.N }, (_, i) => ({ name: studentName(i), login: studentId(i) })) }),
  });
  await run.create({ rosterId: roster, deck: { id: "load", title: "Load test", questions: [{ ...QUESTION, id: "q1" }] } });
  joinRows(run, await run.join({ roster: true }));
  for (const round of [0, 1]) {
    const { t } = await run.tell(round ? "lecture:revote" : "lecture:open", round ? undefined : "q1");
    await run.arrivals(round ? "asked again to phone" : "question open to phone", `question 0.${round}`, t);
    await run.answers({ q: 0, over: 3000 });
    const closed = await run.tell("lecture:close");
    await run.arrivals("close to votes closed on phone", `votes 0.${round}`, closed.t, { results: true });
  }
  const { t } = await run.tell("lecture:reveal");
  await run.arrivals("reveal to answer and results on phone", "results 0.1", t, { results: true });
  await run.serverLine("voting twice");
  await run.checkReport((await run.tell("lecture:finish")).reportId);
}

async function badMoment(run, { silent }) {
  run.title(`3. a bad moment: all ${run.N} drop mid-question${silent ? " without the server noticing" : ""}, and come back`);
  await run.create({ quick: true });
  joinRows(run, await run.join());
  // one ordinary question first, so there are scores to lose
  await askGame(run, 0);
  await run.arrivals("last answer to results on phone", "results 0", await run.answers({ q: 0, over: 3000 }), { results: true });
  await askGame(run, 1);
  await run.answers({ q: 1, over: 1500, share: "half" });
  let ended = null;
  run.host.once("game:results", (r) => { ended = { at: now(), answered: r.answered }; });

  const back = await run.each("drop", { q: 1, over: 3000, silent });
  const rejoined = back.flatMap((b) => b.rejoined), answers = back.flatMap((b) => b.answers);
  run.row("drop to back in the game", rejoined.map((r) => r.ms));
  run.errors(rejoined, "phones refused when they came back");
  run.count(rejoined.filter((r) => r.placeLost).length, "phones came back to the wrong score or answer");
  run.count(rejoined.filter((r) => r.questionGone).length, "phones came back to find the question over before they had answered");
  run.errors(answers, "answers refused after coming back");
  run.row("answer to acknowledgement", answers.map((r) => r.ms));
  const last = Math.max(...answers.filter((r) => !r.error).map((r) => r.at));
  if (ended && ended.answered < run.N) {
    run.count(1, `question ended by itself with ${ended.answered} of ${run.N} answers in`);
    const got = await run.flat("arrivals", { key: "results 1" });
    run.count(got.filter((t) => t === null).length, "phones never got the results of that question");
  } else if (answers.length) {
    await run.arrivals("last answer to results on phone", "results 1", last, { results: true });
  }
  await run.serverLine("dropping and coming back");
  if (!silent) await endGame(run);
}

async function mistypes(run, { mistype }) {
  const wrong = Math.round((run.N * mistype) / 100);
  run.title(`4. ${wrong} of ${run.N} (${mistype}%) mistype the PIN before getting it right`);
  await run.create({ quick: true });
  const res = await run.join({ wrong });
  joinRows(run, res);
  const locked = res.filter((r) => r.refused);
  console.log(`  wrong-guess limiter: ${locked.length} of ${run.N} students refused with the right PIN (${res.reduce((t, r) => t + r.refused, 0)} joins, ${res.reduce((t, r) => t + r.lookupRefused, 0)} lookups)`);
  if (locked.length) console.log(`  the last of them got in after ${(Math.max(...locked.map((r) => r.ms)) / 1000).toFixed(1)} s. Reported, not counted as a failure: how strict to be is a security decision`);
  console.log(`  O8 "nobody is refused for sharing an address": ${locked.length ? "NOT MET" : "met"} at ${mistype}% mistyping`);
}

if (process.argv[2] === "--phones") phones();
else await main();
