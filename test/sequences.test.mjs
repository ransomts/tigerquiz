// Thousands of made-up lessons, each a random run of the things hosts, slides,
// students and bad networks can do, in any order. After every step the rules in
// specs/ must hold for the real code. The specs prove the rules for the design;
// this is what ties them to lib/.
//   npm run test:sequences                      a fresh set every time
//   npm run test:sequences -- --seed 42         the run a failure told you about
//   npm run test:sequences -- --lessons 20000   a longer look
//
// It speaks to the real message handlers through a pretend network, with the
// clock under its control, so a lesson takes about a millisecond. A failure is
// cut down to the fewest steps that still show it.
import { mock } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i < 0 ? fallback : Number(process.argv[i + 1]); };
const SEED = arg("--seed", Math.floor(Math.random() * 1e9));
const LESSONS = arg("--lessons", 3000);
const STEPS = 60;

const DATA = await mkdtemp(path.join(tmpdir(), "tq-seq-"));
process.env.TIGERQUIZ_DATA = DATA;
const store = await import("../lib/db.js");
const { attachSockets } = await import("../lib/sockets.js");
const { Room } = await import("../lib/room.js");
const { LectureRoom, deckQuiz } = await import("../lib/lecture.js");
const { prepareQuiz } = await import("../lib/content.js");
const { rooms } = await import("../lib/registry.js");
const { normalizeQuestion } = await import("../lib/questions.js");
const { forToken } = await import("../lib/uploads.js");
store.open(DATA);
const db = new DatabaseSync(path.join(DATA, "tigerquiz.db"), { readOnly: true });
const rows = db.prepare(`SELECT idx, player, response, correct, points FROM answers WHERE game_id = ? ORDER BY idx`);
const gameRow = db.prepare(`SELECT scoring, kind, ended_at FROM games WHERE id = ?`);
const playerRows = db.prepare(`SELECT name, team, score FROM players WHERE game_id = ?`);

console.log(`seed ${SEED}, ${LESSONS} lessons of each kind`);
console.log = () => {}; // the server says when rooms open; not three thousand times
// The server answers a broken handler with an error and carries on. Here that is a failure.
let broke = null;
console.error = (what, e) => { broke = e?.rule ? e : new Error(`${what} ${e?.stack ?? ""}`); };
const say = (s) => process.stdout.write(`${s}\n`);

/** Small and seedable, so a failure can be played again. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- a pretend network ----------
class Net {
  constructor() { this.all = new Map(); this.n = 0; this.seen = /** @type {(s: any, ev: string, msg: any) => void} */ (() => {}); this.sockets = { sockets: this.all }; }
  on(event, fn) { if (event === "connection") this.welcome = fn; }
  to(target) { return { emit: (ev, msg) => { for (const s of this.all.values()) if (s.id === target || s.rooms.has(target)) s.emit(ev, msg); } }; }
  connect() {
    const handlers = new Map();
    const net = this;
    const s = {
      id: `s${++this.n}`, data: /** @type {any} */ ({}), rooms: new Set(),
      handshake: { address: "10.0.0.1", headers: {} }, request: { headers: {} },
      on(ev, fn) { handlers.set(ev, fn); },
      join(r) { s.rooms.add(r); }, leave(r) { s.rooms.delete(r); },
      emit(ev, msg) { net.seen(s, ev, msg); },
      /** Send a message as a phone would, and return what came back. */
      async send(ev, ...args) { let reply; await handlers.get(ev)(...args, (r) => { reply = r; }); if (reply) net.seen(s, "reply", reply); return reply; },
      /** Send exactly this, with nothing added. */
      async raw(ev, ...args) { await handlers.get(ev)(...args); },
      async drop() { net.all.delete(s.id); s.rooms.clear(); await handlers.get("disconnect")(); },
      disconnect() { net.all.delete(s.id); s.rooms.clear(); handlers.get("disconnect")(); },
      events: () => [...handlers.keys()],
    };
    this.all.set(s.id, s);
    this.welcome(s);
    return s;
  }
}

const NAMES = ["ada", "alan", "grace", "mary"];
const secret = (i) => `SECRET-${i}-`;
const JUNK = [null, undefined, 7, -1, "x", "", [], {}, { pin: null }, { pin: {} }, true, [null], { x: null, y: {} }, Number.NaN];
const questions = [
  { type: "choice", text: "one", choices: ["a", "b"], answer: 1 },
  { type: "multi", text: "two", choices: ["a", "b", "c"], answers: [0, 2] },
  { type: "poll", text: "three", choices: ["a", "b"] },
  { type: "truefalse", text: "four", answer: 0, weight: 2 },
  { type: "choice", text: "five", choices: ["a", "b", "c"], answer: 0 },
  { type: "file", text: "six" },
].map((q, i) => ({ ...q, time: 20, explanation: secret(i) }));
// mostly right: points paid wrongly only show when there are points
const rightTo = [1, [0, 2], 0, 0, 0];
const wrongTo = [0, [1], 1, 1, 2];

const rule = (ok, name, detail = "") => { if (!ok) throw Object.assign(new Error(`${name}${detail ? `: ${detail}` : ""}`), { rule: name }); };

/** What both kinds of lesson share: people whose phones come and go. */
class Lesson {
  constructor(room, net, host) { this.room = room; this.net = net; this.host = host; this.phones = new Map(); this.seats = new Map(); this.removed = new Set(); }
  /** The steps both kinds have. Says whether this was one of them. */
  async shared([what, who, x]) {
    const name = NAMES[who % NAMES.length];
    const phone = this.phones.get(name);
    if (what === "join" && !phone) {
      const s = this.net.connect();
      const r = await s.send("player:join", { pin: this.room.pin, name });
      if (this.removed.has(name)) rule(!r.ok, "RemovedStaysRemoved");
      if (r.ok) { this.phones.set(name, s); this.seats.set(name, r.seat); } else await s.drop();
    } else if (what === "wifi" && phone) {
      // the signal went and came back before the server noticed the first connection had died
      const stranger = this.net.connect();
      const no = await stranger.send("player:join", { pin: this.room.pin, name });
      rule(!no.ok, "PlaceIsTheirs", `somebody else took ${name}'s place`);
      await stranger.drop();
      const s = this.net.connect();
      const r = await s.send("player:join", { pin: this.room.pin, name, seat: this.seats.get(name) });
      rule(r.ok, "PlaceIsKept", `${name}: ${r.error}`);
      this.phones.set(name, s);
      const old = await phone.send("player:answer", 1);
      rule(!old.ok, "PlaceIsTheirs", "the dead connection could still answer");
      await phone.drop();
      rule(this.room.players.get(name)?.connected, "PlaceIsKept", `${name} was marked as gone`);
    } else if (what === "drop" && phone) {
      this.phones.delete(name);
      await phone.drop();
    } else if (what === "hostdrop" && this.host) {
      const h = this.host; this.host = null; await h.drop();
    } else if (what === "hostback" && !this.host) {
      const h = this.net.connect();
      const r = await h.send("host:resume-session", { pin: this.room.pin, token: this.room.hostToken });
      if (r.ok) this.host = h; else await h.drop();
    } else if (what === "wait") mock.timers.tick(100 + (x % 9) * 2500);
    else if (what === "junk") {
      const from = x % 2 && this.host ? this.host : phone;
      if (!from) return true;
      // junk with a reveal or a finish is still a reveal or a finish
      const events = from.events().filter((e) => !["disconnect", "lecture:reveal", "lecture:finish"].includes(e));
      try { await from.raw(events[x % events.length], JUNK[(x >> 3) % JUNK.length]); }
      catch (e) { rule(false, "JunkIsHarmless", `${events[x % events.length]} ${JSON.stringify(JUNK[(x >> 3) % JUNK.length])}: ${e.message}`); }
    } else return false;
    return true;
  }
}

class Game extends Lesson {
  tokens = new Map(); // the upload token each phone holds
  static steps = ["join", "join", "drop", "wifi", "answer", "answer", "answer", "answer", "answer", "next", "next", "next", "jump", "jump", "jump", "prev", "skip", "revote", "pause", "resume", "remove", "wait", "hostdrop", "hostback", "hostback", "again", "junk"];
  static open(net, rnd) {
    const opts = { scoring: rnd() > 0.2, teams: rnd() < 0.3 ? 2 : 0 };
    const quiz = prepareQuiz({ id: "seq", title: "Sequences", questions: questions.map(normalizeQuestion) });
    const g = new Game(new Room(net, "123456", "none", quiz, null, null, opts), net, null);
    return g;
  }
  onMessage(s, ev, msg) {
    const { room } = this;
    if (ev === "game:restarted" && s.data.role === "player") this.tokens.set(s.data.name, msg.uploadToken);
    if (ev === "reply" && msg.uploadToken) this.tokens.set(msg.name, msg.uploadToken);
    if (room.state === "question" && ev !== "game:paused") rule(!JSON.stringify(msg ?? null).includes(secret(room.qIndex)), "NothingEarly", ev);
  }
  async step(op) {
    const [what, who, x] = op;
    const { room, host } = this;
    const was = { state: room.state, paused: room.paused, answers: room.answers.size };
    const name = NAMES[who % NAMES.length];
    if (await this.shared(op)) { /* done */ }
    else if (what === "answer") {
      const q = room.question;
      const phone = this.phones.get(name);
      if (!q || !phone) return;
      if (q.type === "file") return;
      const r = await phone.send("player:answer", (x % 4 ? rightTo : wrongTo)[room.qIndex]);
      if (was.paused) rule(!r.ok, "PauseHolds");
      if (r.ok && was.state === "question" && room.state === "results") {
        for (const [n, p] of room.players) if (p.connected) rule(room.answers.has(n), "NobodyCutOff", `${n} was still thinking`);
      }
    } else if (host) {
      if (what === "next") await host.send(room.state === "lobby" ? "host:start" : "host:next");
      if (what === "jump") await host.send("host:goto", x % questions.length);
      if (what === "prev") await host.send("host:prev");
      if (what === "skip") await host.send("host:skip");
      if (what === "revote") await host.send("host:revote");
      if (what === "pause") await host.send("host:pause", true);
      if (what === "resume") await host.send("host:pause", false);
      if (what === "again") await host.send("host:replay");
      if (what === "remove" && x % 3 === 0 && room.players.has(name)) {
        const answered = room.state === "question" && room.answers.has(name);
        await host.send("host:kick", name);
        this.phones.delete(name);
        this.removed.add(name);
        if (answered && room.state === "question") rule(!room.answers.has(name), "OnlyPlayersCounted");
      }
    }
    if (rooms.has(room.pin)) this.check();
  }
  check() {
    const { room } = this;
    const stored = rows.all(room.id);
    for (const p of room.players.values()) {
      const mine = stored.filter((r) => r.player === p.name);
      const total = mine.reduce((t, r) => t + Number(r.points), 0);
      rule(p.score === total, "ScoreMatchesReport", `${p.name} has ${p.score}, the report says ${total}`);
      // a streak is however many right answers in a row the report ends with
      let streak = 0;
      for (const r of mine) if (!["poll", "file"].includes(questions[Number(r.idx)].type)) streak = r.correct === 1 ? streak + 1 : 0;
      if (room.scoring) rule((p.streak || 0) === streak, "StreakMatchesReport", `${p.name} has ${p.streak}, the report says ${streak}`);
      rule(!this.removed.has(p.name), "RemovedStaysRemoved");
      // the phone can still hand in a file, to the game being played now
      if (p.connected) rule(forToken(this.tokens.get(p.name))?.gameId === room.id, "UploadsReachThisGame", p.name);
    }
    if (room.state === "question") {
      for (const n of room.answers.keys()) rule(room.players.has(n), "OnlyPlayersCounted", n);
      rule(this.host || room.paused, "WaitsForHost");
    }
    if (room.state === "results") {
      const now = stored.filter((r) => r.idx === room.qIndex && r.response != null).length;
      rule(room.lastResults.answered === now, "ChartMatchesReport", `${room.lastResults.answered} on screen, ${now} stored`);
    }
    // whatever was chosen at the start holds for every game played in this room
    const g = gameRow.get(room.id);
    rule(!!g.scoring === room.scoring && g.kind === "live", "ReportKnowsTheGame", JSON.stringify(g));
    if (room.teams) for (const r of playerRows.all(room.id)) {
      const p = room.players.get(r.name);
      if (p) rule(r.team === room.teams[p.team], "ReportKnowsTheTeam", `${r.name}: ${r.team}`);
    }
    if (room.state === "end" && g.ended_at) for (const r of playerRows.all(room.id)) {
      const p = room.players.get(r.name);
      if (p) rule(r.score === p.score, "ScoreMatchesReport", `final ${r.score} for ${p.score}`);
    }
  }
}

class Lecture extends Lesson {
  accepted = new Map(); // question and student -> the answer they were told was taken
  revealed = new Set();
  static steps = ["join", "join", "drop", "wifi", "answer", "answer", "answer", "answer", "open", "open", "close", "close", "reveal", "revote", "idle", "wait", "hostdrop", "hostback", "hostback", "stray", "junk", "finish"];
  static open(net) {
    const deck = { id: "seq", title: "Sequences", questions: questions.filter((q) => !["multi", "file"].includes(q.type)).map((q, i) => ({ ...q, id: `q${i}`, explanation: secret(i) })) };
    const l = new Lecture(new LectureRoom(net, "123456", "none", deckQuiz(deck), null), net, null);
    return l;
  }
  onMessage(s, ev, msg) {
    const text = JSON.stringify(msg ?? null);
    this.room.quiz.questions.forEach((_, i) => {
      if (text.includes(secret(i))) rule(this.revealed.has(i), "NothingEarly", `${ev} sent the answer to question ${i}`);
    });
  }
  async step(op) {
    const [what, who, x] = op;
    const { room, host } = this;
    const was = room.state;
    const name = NAMES[who % NAMES.length];
    if (await this.shared(op)) { /* done */ }
    else if (what === "answer") {
      const phone = this.phones.get(name);
      if (!phone) return;
      const value = x % 2;
      const r = await phone.send("player:answer", value);
      if (r.ok) {
        rule(!this.revealed.has(room.qIndex), "RevealIsFinal", "a vote was taken after the answer was out");
        this.accepted.set(`${room.qIndex} ${name}`, String(value));
      }
    } else if (host) {
      if (what === "open") await host.send("lecture:open", `q${x % room.quiz.questions.length}`);
      if (what === "close") await host.send("lecture:close");
      if (what === "reveal") { if (was === "votes") this.revealed.add(room.qIndex); await host.send("lecture:reveal"); }
      if (what === "revote") await host.send("lecture:revote");
      if (what === "idle") await host.send("lecture:idle");
      if (what === "finish" && x % 8 === 0) await host.send("lecture:finish");
      if (what === "stray") {
        // the messages that run a game reach the same server; they must do nothing here
        const ev = ["host:next", "host:prev", "host:goto", "host:skip", "host:revote", "host:replay", "host:start", "host:pause", "host:kick"][x % 9];
        await host.send(ev, ev === "host:goto" ? 0 : ev === "host:kick" ? name : undefined);
        rule(ev !== "host:kick" || !this.phones.has(name) || room.players.has(name), "StrayMessagesDoNothing", "a student was removed");
        rule(room.state === was, "StrayMessagesDoNothing", `${ev}: ${was} became ${room.state}`);
      }
    }
    this.check();
  }
  check() {
    const stored = new Map(rows.all(this.room.id).map((r) => [`${r.idx} ${r.player}`, r.response]));
    for (const [k, v] of this.accepted) rule(stored.get(k) === v, "EveryVoteStored", `${k}: accepted ${v}, stored ${stored.get(k)}`);
    rule(stored.size === this.accepted.size, "EveryVoteStored", "more is stored than was accepted");
    for (const i of this.revealed) rule(this.room.asked.get(i)?.phase === "results", "RevealIsFinal");
  }
}

// ---------- playing ----------
/** Play one lesson. Returns what went wrong, or null. */
async function play(Kind, seed, steps) {
  rooms.clear();
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 });
  const net = new Net();
  attachSockets(/** @type {any} */ (net));
  let at = -1;
  broke = null;
  try {
    const lesson = Kind.open(net, random(seed));
    rooms.set(lesson.room.pin, lesson.room);
    net.seen = (s, ev, msg) => lesson.onMessage(s, ev, msg);
    await lesson.step(["hostback", 0, 0]);
    for (at = 0; at < steps.length; at++) {
      if (!rooms.has(lesson.room.pin)) break; // everybody left and it closed
      await lesson.step(steps[at]);
      if (broke) throw broke;
    }
    return null;
  } catch (e) {
    return { rule: e.rule ?? "NoErrors", message: e.message, at, stack: e.rule ? "" : e.stack };
  }
}

/** Drop every step that is not needed to break the same rule. */
async function shortest(Kind, seed, steps, fault) {
  let best = steps.slice(0, fault.at + 1);
  for (let again = true; again;) {
    again = false;
    for (let i = best.length - 1; i >= 0; i--) {
      const fewer = best.filter((_, k) => k !== i);
      const f = await play(Kind, seed, fewer);
      if (f?.rule === fault.rule) { best = fewer; fault = f; again = true; }
    }
  }
  return { steps: best, fault };
}

let failed = 0;
for (const Kind of [Game, Lecture]) {
  const found = new Map();
  let bad = 0;
  for (let n = 0; n < LESSONS; n++) {
    const seed = SEED + n;
    const rnd = random(seed ^ 0x5bd1e995);
    const steps = Array.from({ length: STEPS }, () => [Kind.steps[Math.floor(rnd() * Kind.steps.length)], Math.floor(rnd() * NAMES.length), Math.floor(rnd() * 1000)]);
    const fault = await play(Kind, seed, steps);
    if (!fault) continue;
    bad++;
    if (!found.has(fault.rule)) found.set(fault.rule, { seed, ...(await shortest(Kind, seed, steps, fault)) });
  }
  say(`${bad ? "FAIL" : "ok  "} ${Kind.name}: ${LESSONS - bad}/${LESSONS} lessons kept every rule`);
  for (const [name, { seed, steps, fault }] of found) {
    say(`\n  ${name}: ${fault.message}\n    --seed ${seed} --lessons 1, shortest way there:`);
    for (const [what, who, x] of steps) say(`      ${what}${/join|drop|wifi|answer|remove/.test(what) && !what.startsWith("host") ? ` ${NAMES[who]}` : ""}${/answer|jump|open|wait|stray|junk/.test(what) ? ` (${x})` : ""}`);
    if (fault.stack) say(fault.stack.split("\n").slice(1, 4).join("\n"));
  }
  failed += bad;
}
mock.timers.reset();
db.close();
store.close();
await rm(DATA, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
