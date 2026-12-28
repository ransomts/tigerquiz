// What people see: a game, a homework and a lecture in a real browser, from
// setup to report, plus the rules in docs/design.md that can be measured.
//   npm run test:browser
//   npm run test:browser -- --shots DIR   also save every screen it visits
//   npm run screenshots                   retake docs/images
// Needs Chrome or Chromium; set CHROME if it is somewhere unusual.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { io } from "socket.io-client";
import puppeteer from "puppeteer-core";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CHROME = process.env.CHROME || ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
if (!CHROME) { console.error("No Chrome found. Set CHROME to its path."); process.exit(2); }
const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
const SHOTS = arg("--shots");
const DOCS = process.argv.includes("--docs") ? path.join(ROOT, "docs/images") : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const PROJECTOR = { width: 1920, height: 1080 };
const PHONE = { width: 390, height: 780, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DESK = { width: 1280, height: 900 };

const freePort = () => /** @type {Promise<number>} */ (new Promise((resolve, reject) => {
  const probe = createServer();
  probe.on("error", reject);
  probe.listen(0, () => {
    const { port } = /** @type {import("node:net").AddressInfo} */ (probe.address());
    probe.close(() => resolve(port));
  });
}));
const PORT = await freePort();
const DECK_PORT = await freePort();
// The pictures should show an address students could use, so Chrome is told that
// a made-up name means this machine.
const SITE = DOCS ? "quiz.example.edu" : "localhost";
const URL_ = `http://localhost:${PORT}`;
const PAGES = `http://${SITE}:${PORT}`;
const DATA = await mkdtemp(path.join(tmpdir(), "tq-browser-"));
const TAG = `test-browser-${process.pid}`;

let count = 0;
const fail = [];
function check(name, cond, extra = "") {
  count += 1;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${!cond && extra ? `\n       ${extra}` : ""}`);
  if (!cond) fail.push(name);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 6000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) {
    try { if (await fn()) return true; } catch {}
  }
  return false;
}
const put = (p, body) => fetch(`${URL_}/api/${p}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// ---------- measuring a screen ----------
/**
 * Runs in the page. Every visible piece of text, with its real contrast (all
 * the translucent layers and dimming behind it included) and size, and every
 * control a screen reader would find without a name.
 */
function measure() {
  const parse = (c) => { const m = c.match(/[\d.]+/g).map(Number); return { rgb: m.slice(0, 3), a: m[3] ?? 1 }; };
  const over = (top, a, under) => top.map((v, i) => v * a + under[i] * (1 - a));
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const seen = (el) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && el.getClientRects().length > 0 && !el.closest(".sr-only");
  const texts = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    const text = n.nodeValue.trim();
    if (!/[\p{L}\p{N}]/u.test(text) || !el || el.closest("script,style,option,noscript") || !seen(el)) continue;
    if (el.closest(":disabled, .is-paused")) continue; // switched off on purpose
    const chain = [];
    for (let e = el; e; e = e.parentElement) chain.unshift(e);
    const under = [[255, 255, 255]];
    for (const e of chain) { const b = parse(getComputedStyle(e).backgroundColor); under.push(over(b.rgb, b.a, under.at(-1))); }
    const cs = getComputedStyle(el);
    let bg = under.at(-1);
    const ink = parse(cs.color);
    let fg = over(ink.rgb, ink.a, bg);
    for (let i = chain.length - 1; i >= 0; i--) {
      const o = Number(getComputedStyle(chain[i]).opacity);
      if (o < 1) { fg = over(fg, o, under[i]); bg = over(bg, o, under[i]); }
    }
    const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
    const px = parseFloat(cs.fontSize);
    texts.push({
      text: text.slice(0, 40), px, contrast: (hi + 0.05) / (lo + 0.05),
      need: px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700) ? 3 : 4.5,
      where: el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}.${el.className}`,
      control: !!el.closest("button, select, footer, .controls, .banner"),
    });
  }
  const unnamed = [...document.querySelectorAll("input, select, textarea, button, a[href], [tabindex='0']")].filter(seen)
    .filter((e) => {
      const f = /** @type {any} */ (e);
      return !(e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") || (f.labels && f.labels.length) || (/^(BUTTON|A)$/.test(e.tagName) && /[\p{L}\p{N}]/u.test(e.textContent)));
    }).map((e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : `.${e.className}`}`);
  const clickable = [...document.querySelectorAll("span, div")].filter((e) => /** @type {any} */ (e).onclick && seen(e)).map((e) => `${e.tagName.toLowerCase()}.${e.className}`);
  const wide = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  return { texts, unnamed, clickable, wide };
}

/** Smallest text each setting allows, in CSS pixels; see docs/design.md. */
const SMALLEST = { projector: 24, phone: 13.5, desk: 13.5 };
const visited = new Set();
async function screen(target, page, name, setting, { allow = [] } = {}) {
  // let the entrance animations finish, or half-faded text is measured
  await sleep(550);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const m = await target.evaluate(measure);
  visited.add(name);
  const faint = m.texts.filter((t) => t.contrast < t.need - 0.02);
  check(`${name}: text is readable against its background`, !faint.length,
    faint.slice(0, 6).map((t) => `"${t.text}" ${t.where} ${t.contrast.toFixed(1)}, needs ${t.need}`).join("; "));
  // what the host clicks is read from the desk, not from the back row
  const small = m.texts.filter((t) => t.px < SMALLEST[setting] - 0.1 && !(setting === "projector" && t.control));
  check(`${name}: text is big enough`, !small.length, [...new Set(small.map((t) => `"${t.text}" ${t.where} ${t.px.toFixed(0)}px`))].slice(0, 6).join("; "));
  check(`${name}: every control has a name`, !m.unnamed.length, m.unnamed.join(", "));
  const mouse = m.clickable.filter((c) => !allow.includes(c));
  check(`${name}: nothing works only with a mouse`, !mouse.length, [...new Set(mouse)].join(", "));
  check(`${name}: nothing spills off the side`, m.wide <= 1, `${m.wide}px`);
}
const forDocs = async (page, name) => { if (DOCS) await page.screenshot({ path: path.join(DOCS, `${name}.png`) }); };

// ---------- pages ----------
const errors = [];
function watch(page, who) {
  page.on("pageerror", (e) => errors.push(`${who}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon/.test(m.text() + (m.location()?.url ?? ""))) errors.push(`${who}: ${m.text()}`); });
}
/** A page with its own storage, as if on somebody else's machine. */
async function open(browser, url, viewport, who) {
  const page = await (await browser.createBrowserContext()).newPage();
  watch(page, who);
  await page.setViewport(viewport);
  await page.goto(`${PAGES}/${url}`, { waitUntil: "load" });
  return page;
}
const active = (p) => p.evaluate(() => /** @type {HTMLElement} */ (document.querySelector(".screen.active"))?.innerText.replace(/\s+/g, " ") ?? "");
const says = (p, re, ms) => until(async () => re.test(await active(p)), ms);
const on = (p, id) => until(() => p.$eval(`#${id}`, (e) => e.classList.contains("active")));
const textOf = (p, sel) => p.$eval(sel, (e) => e.textContent);
/** Tab until the wanted control has focus, the way somebody without a mouse would. */
async function tabTo(p, sel, n = 0) {
  for (let i = 0; i < 40; i++) {
    if (await p.evaluate((s, k) => document.activeElement === document.querySelectorAll(s)[k], sel, n)) return true;
    await p.keyboard.press("Tab");
  }
  return false;
}
async function pressOn(p, sel, n = 0, key = "Enter") {
  const found = await tabTo(p, sel, n);
  await p.keyboard.press(key);
  return found;
}

// ---------- a live game, projector and phones ----------
const TRUTH = {
  1: () => 1, 2: () => 0, 3: () => [1, 2], 4: () => 206, 5: () => "Au", 6: () => "391", 7: () => ["100", "0"],
  8: (q) => ["Moon landing", "Fall of the Berlin Wall", "First iPhone", "COVID-19 pandemic"].map((t) => q.items.indexOf(t)),
  9: (q) => q.lefts.map((l) => q.rights.indexOf({ France: "Paris", Japan: "Tokyo", Kenya: "Nairobi", Peru: "Lima" }[l])),
  10: () => ({ x: 0.5, y: 0.5 }), 11: () => "Ice is less dense than water, so it floats.", 12: () => 1, 13: () => ["density"], 15: () => 0,
};
const WRONG = { 1: () => 0, 2: () => 1, 3: () => [0], 4: () => 150, 5: () => "Ag", 6: () => "381", 7: () => ["90", "0"], 15: () => 2 };

async function game(browser) {
  const host = await open(browser, "host.html", PROJECTOR, "host");
  await until(() => host.$eval("#quizSel", (e) => /** @type {any} */ (e).options.length > 1));
  await host.select("#quizSel", "all-types");
  await host.select("#rosterSel", "period3");
  await screen(host, host, "host-setup", "desk");
  await forDocs(host, "01-choose-quiz");
  await host.click("#createBtn");
  await on(host, "lobby");
  const pin = await textOf(host, "#lobbyPin");

  // typing the PIN by hand, at a human pace, must not spend the class's wrong guesses
  const ada = await open(browser, "", PHONE, "phone");
  await ada.evaluate(() => { /** @type {any} */ (window).asked = 0; window.eval("socket").onAnyOutgoing((ev) => { if (ev === "player:lobby") /** @type {any} */ (window).asked += 1; }); });
  await screen(ada, ada, "phone-join", "phone");
  for (const digit of pin) { await ada.type("#pin", digit); await sleep(300); }
  await until(() => ada.$eval("#ident", (e) => !(/** @type {HTMLElement} */ (e).hidden)));
  check("a PIN is only looked up once it is all there", (await ada.evaluate(() => /** @type {any} */ (window).asked)) === 1, `${await ada.evaluate(() => /** @type {any} */ (window).asked)} lookups`);
  await forDocs(ada, "03-student-join");
  await ada.type("#name", "Ada");
  await ada.type("#ident", "Ada Lovelace");
  await ada.click("#joinBtn");
  check("a phone joins", await says(ada, /You're in/));
  await screen(ada, ada, "phone-wait", "phone");
  await ada.reload({ waitUntil: "load" });
  check("a refreshed phone is still in the game", await says(ada, /You're in, Ada/));

  const bots = [];
  for (const [name, who, misses] of /** @type {[string, string, number[]][]} */ ([["Alan", "Alan Turing", [3, 7]], ["Grace", "Grace Hopper", [2, 3, 4, 7]], ["Charles", "Charles Babbage", [1, 3, 5, 6, 7, 15]]])) {
    const s = io(URL_, { forceNew: true });
    s.on("game:question", (q) => {
      const say = (misses.includes(q.index) && WRONG[q.index]) || TRUTH[q.index];
      if (say) setTimeout(() => s.emit("player:answer", say(q), () => {}), 120 + 60 * misses.length);
    });
    await new Promise((r) => s.emit("player:join", { pin, name, identifier: who }, r));
    bots.push(s);
  }
  await until(() => host.$eval("#playerCount", (e) => e.textContent === "4"));
  await screen(host, host, "host-lobby", "projector");
  await forDocs(host, "02-lobby");

  await host.click("#startBtn");
  await says(host, /Welcome!/);
  await screen(host, host, "host-slide", "projector");
  await forDocs(host, "04-slide");
  await host.keyboard.press("Space");
  await says(host, /Red Planet/);
  // the keyboard works the control it is on, and only drives the game when it is on none
  await pressOn(host, "#pauseBtn", 0, "Space");
  check("a focused button does its own job", await until(() => host.$eval("body", (e) => e.classList.contains("is-paused"))), await active(host));
  if (await host.$eval("body", (e) => e.classList.contains("is-paused"))) await host.click("#pauseBtn");
  await host.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
  if (await says(host, /3 \/ 4 answered/, 2500)) { await screen(host, host, "host-question", "projector"); await forDocs(host, "05-question-live"); }
  await screen(ada, ada, "phone-choice", "phone");
  await ada.evaluate(() => /** @type {any} */ (document.querySelectorAll("#answerArea .choice")[1]).click());
  await on(host, "results");
  await screen(host, host, "host-results", "projector");
  await forDocs(host, "06-results");
  await says(ada, /Correct!/);
  await screen(ada, ada, "phone-right", "phone");

  for (let i = 2; i <= 15; i++) {
    await host.evaluate(() => { if (document.querySelector("#results.active")) /** @type {any} */ (document.getElementById("nextBtn")).click(); });
    if (!(await until(() => ada.evaluate((k) => window.eval("lastQuestion")?.index === k, i)))) break;
    const type = await ada.evaluate(() => window.eval("lastQuestion").type);
    if (i !== 2 && TRUTH[i]) {
      const q = await ada.evaluate(() => window.eval("lastQuestion"));
      await ada.evaluate((r) => window.eval("answer")(r), TRUTH[i](q));
      // the last answer closes the question; the file question has none coming
      await until(() => host.$eval("#results", (e) => e.classList.contains("active")), 1500);
    } else await sleep(300);
    if (await host.$eval("#question", (e) => e.classList.contains("active"))) await host.click("#skipBtn");
    await on(host, "results");
    if (i === 2) { await says(ada, /No answer/); await screen(ada, ada, "phone-no-answer", "phone"); }
    if (["multi", "slider", "blank", "order", "match", "hotspot", "longtext", "wordcloud"].includes(type)) await screen(host, host, `host-results-${type}`, "projector");
  }
  await host.click("#nextBtn");
  await on(host, "end");
  await until(() => host.$eval("#finalBoard", (e) => !(/** @type {HTMLElement} */ (e).hidden)), 9000);
  await screen(host, host, "host-podium", "projector");
  await forDocs(host, "07-podium");
  await says(ada, /of 4/);
  await screen(ada, ada, "phone-end", "phone");
  const link = await host.$eval("#reportLink", (e) => /** @type {any} */ (e).href);
  check("the end links to the report", /reports\.html#./.test(link), link);
  bots.forEach((s) => s.close());

  // ---------- afterwards, at a desk ----------
  const desk = await open(browser, "reports.html", DESK, "reports");
  await until(() => desk.$eval("#gameList", (e) => /Every Question Type/.test(e.textContent)));
  await screen(desk, desk, "reports-list", "desk");
  await forDocs(desk, "08-reports-list");
  await desk.goto(link, { waitUntil: "load" });
  await desk.reload({ waitUntil: "load" });
  check("the report names who was absent", await until(async () => /Katherine Johnson/.test(await textOf(desk, "#dAbsent"))));
  await screen(desk, desk, "reports-detail", "desk");
  await forDocs(desk, "09-report-detail");
  await desk.setViewport({ width: 390, height: 780 });
  await screen(desk, desk, "reports-detail-narrow", "desk");
  await desk.setViewport(DESK);
  await desk.click("#backLink");
  await desk.click("#tabStudents");
  await until(async () => /Ada Lovelace/.test(await textOf(desk, "#studentsPane")));
  check("a student opens from the keyboard", await (async () => {
    await pressOn(desk, "#studentsPane tbody tr, #studentsPane tbody button, #studentsPane tbody a");
    return until(async () => /Every Question Type/.test(await textOf(desk, "#studentDetail")), 1500);
  })());
  if (!/Every Question Type/.test(await textOf(desk, "#studentDetail"))) await desk.evaluate(() => /** @type {any} */ (document.querySelector("#studentsPane tbody tr")).click());
  await screen(desk, desk, "reports-students", "desk");
  await forDocs(desk, "10-students-across-games");
}

// ---------- homework, every question type, without a mouse ----------
async function homework(browser) {
  const assign = async () => (await fetch(`${URL_}/api/assignments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quizId: "all-types", rosterId: "period3", scoring: true }) })).json();
  const { code } = await assign();
  const p = await open(browser, `?pin=${code}`, PHONE, "homework");
  await until(() => p.$eval("#ident", (e) => !(/** @type {HTMLElement} */ (e).hidden)));
  await tabTo(p, "#name"); await p.keyboard.type("Grace H");
  await tabTo(p, "#ident"); await p.keyboard.type("1003"); await p.keyboard.press("Enter");
  check("homework: joins from the keyboard", await on(p, "question"));

  const T = "#answerArea";
  const submit = () => pressOn(p, "#submitBtn");
  /** @type {Record<string, () => Promise<any>>} */
  const HOW = {
    choice: () => pressOn(p, `${T} .choice`, 1),
    truefalse: () => pressOn(p, `${T} .choice`, 0),
    poll: () => pressOn(p, `${T} .choice`, 1),
    multi: async () => {
      await pressOn(p, `${T} .choice`, 1, "Space"); await pressOn(p, `${T} .choice`, 2, "Space");
      check("homework: a picked answer says it is picked", await p.$$eval(`${T} .choice`, (b) => b.map((x) => x.getAttribute("aria-pressed")).join() === "false,true,true,false"));
      await submit();
    },
    slider: async () => { await tabTo(p, `${T} input`); await p.keyboard.press("ArrowRight"); await submit(); },
    text: async () => { await tabTo(p, `${T} input`); await p.keyboard.type("Au"); await p.keyboard.press("Enter"); },
    numeric: async () => { await tabTo(p, `${T} input`); await p.keyboard.type("391"); await p.keyboard.press("Enter"); },
    blank: async () => { await tabTo(p, `${T} input`); await p.keyboard.type("100"); await p.keyboard.press("Enter"); await p.keyboard.type("0"); await p.keyboard.press("Enter"); },
    order: async () => { for (let i = 0; i < 4; i++) await pressOn(p, `${T} .orderitem`, i); await submit(); },
    match: async () => { for (let i = 0; i < 4; i++) await pressOn(p, `${T} .matchitem.right`, i); await submit(); },
    // the one type that needs a pointer; see X1 in docs/user-stories.md
    hotspot: async () => { const b = await (await p.$(".hotspotbox img")).boundingBox(); await p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await submit(); },
    longtext: async () => { await tabTo(p, `${T} textarea`); await p.keyboard.type("Ice is less dense."); await submit(); },
    wordcloud: async () => { await tabTo(p, `${T} input`); await p.keyboard.type("density"); await submit(); },
  };
  const done = [];
  for (let i = 0; i < 15; i++) {
    if (!(await on(p, "question"))) break;
    const type = await p.evaluate(() => /** @type {any} */ (document.getElementById("answerArea")).dataset.type ?? "");
    const kind = type || ["choice", "truefalse", "multi", "slider", "text", "numeric", "blank", "order", "match", "hotspot", "longtext", "poll", "wordcloud", "file", "choice"][i];
    if (!["choice", "truefalse", "poll"].includes(kind)) await screen(p, p, `phone-${kind}`, "phone", { allow: ["div.hotspotbox"] });
    if (kind === "file") {
      const input = await p.$("#fileInput");
      await /** @type {any} */ (input).uploadFile(path.join(ROOT, "docs/images/04-slide.png"));
      await until(() => p.$eval("#submitBtn", (e) => !(/** @type {any} */ (e).disabled)));
      await submit();
    } else await HOW[kind]();
    const graded = await on(p, "result");
    if (graded) done.push(kind);
    if (kind === "slider") { await screen(p, p, "phone-streak", "phone"); }
    if (kind === "poll") check("homework: nobody is sent to a host screen that is not there", !/host screen/i.test(await active(p)), await active(p));
    if (!graded) { await p.evaluate(() => window.eval("answer")(0)); await on(p, "result"); }
    await pressOn(p, "#nextBtn");
  }
  check("homework: every type but picture-tap can be answered from the keyboard", done.length === 15, `answered: ${done.join(", ")}`);
  check("homework: reaches the end", await says(p, /All done/));
  await screen(p, p, "phone-homework-end", "phone");
  await p.reload({ waitUntil: "load" });
  check("homework: a refresh goes back to where it was", await says(p, /All done/));
  const next = await assign();
  await p.goto(`${PAGES}/?pin=${next.code}`, { waitUntil: "load" });
  await until(() => p.$eval("#gameTitle", (e) => e.textContent !== ""));
  check("a new join link beats the game before it", (await p.$eval("#pin", (e) => /** @type {any} */ (e).value)) === next.code && (await on(p, "join")));
  await fetch(`${URL_}/api/assignments/${next.code}`, { method: "DELETE" });

  const host = await open(browser, "host.html", DESK, "homework host");
  await until(async () => /1 finished/.test(await textOf(host, "#assignments")));
  check("homework: the setup screen shows who has finished", /1 finished/.test(await textOf(host, "#assignments")));
  await host.evaluate(() => /** @type {any} */ (document.querySelector("#assignments button")).click());
  await host.setViewport(PROJECTOR);
  await screen(host, host, "homework-code", "projector");
}

// ---------- a lecture, driven by a page standing in for the slides ----------
const DECK = {
  id: "browser", title: "Thresholds",
  questions: [
    { id: "recall", type: "choice", text: "Which threshold flags more?", choices: ["0.7", "0.3"], answer: 1, explanation: "ZEBRA. Lower flags more." },
    { id: "feel", type: "poll", text: "How sure are you?", choices: ["Very", "Fairly", "Not"] },
  ],
};
const deckPage = () => `<!doctype html><title>slides</title><iframe id="f" src="${URL_}/stage.html" style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe>
<script>const B=${JSON.stringify(URL_)}, deck=${JSON.stringify(DECK)}; let last={};
const tell=(tq,m={})=>document.getElementById("f").contentWindow.postMessage({tq,...m},B);
addEventListener("message",(e)=>{const d=e.data; if(d.tq==="lecture-ready")e.source.postMessage({tq:"deck",deck},B);
if(d.tq==="session"){tell("hello",{session:d.session});tell("join",{on:true});} if(d.tq==="state")last=d;});</script>`;

async function lecture(browser) {
  const slides = createServer((_q, r) => { r.writeHead(200, { "Content-Type": "text/html" }); r.end(deckPage()); }).listen(DECK_PORT, "127.0.0.1");
  try {
    const page = await (await browser.createBrowserContext()).newPage();
    watch(page, "slides");
    await page.setViewport(PROJECTOR);
    await page.goto(`http://127.0.0.1:${DECK_PORT}/`, { waitUntil: "load" });
    const popup = /** @type {Promise<import("puppeteer-core").Page>} */ (new Promise((r) => page.once("popup", r)));
    await page.evaluate((u) => { window.open(u); }, `${URL_}/lecture.html`);
    const start = await popup;
    await start.setViewport(DESK);
    await until(() => start.$eval("#startBtn", (e) => !(/** @type {any} */ (e).disabled)));
    await start.waitForFunction((r) => [...document.querySelectorAll("#rosterSel option")].some((o) => /** @type {any} */ (o).value === r), {}, "period3");
    await start.select("#rosterSel", "period3");
    await screen(start, start, "lecture-start", "desk");
    await start.click("#startBtn");
    await until(() => start.$eval("#done", (e) => e.classList.contains("active")));
    await start.close();
    const stage = page.frames().find((f) => f.url().includes("stage.html"));
    const tell = (tq, m) => page.evaluate((t, x) => window.eval("tell")(t, x), tq, m ?? {});
    const phase = (want) => until(() => page.evaluate((w) => window.eval("last").phase === w, want));
    check("lecture: the join code reaches the slides", await until(() => stage.evaluate(() => !!document.querySelector("#joinQr svg"))));
    await screen(stage, page, "lecture-join", "projector");
    const pin = await stage.evaluate(() => document.getElementById("joinPin").textContent);
    const p = await open(browser, `?pin=${pin}`, PHONE, "lecture phone");
    await until(() => p.$eval("#ident", (e) => !(/** @type {HTMLElement} */ (e).hidden)));
    await p.type("#ident", "Alan Turing"); await p.click("#joinBtn");
    check("lecture: phones are told to look at the screen", await says(p, /Look at the screen/));
    await screen(p, p, "lecture-phone-wait", "phone");
    await tell("open", { id: "recall" }); await phase("question");
    await says(p, /0\.3/);
    await screen(stage, page, "lecture-question", "projector");
    await screen(p, p, "lecture-phone-question", "phone");
    await pressOn(p, "#answerArea .choice", 1);
    check("lecture: answered from the keyboard", await says(p, /Answer locked in/));
    await tell("close"); await phase("votes");
    check("lecture: the votes do not give the answer away", !/ZEBRA|✓/.test(await stage.evaluate(() => document.body.innerText)) && (await stage.evaluate(() => !document.querySelector(".correct"))));
    await screen(stage, page, "lecture-votes", "projector");
    await tell("reveal"); await phase("results");
    check("lecture: the reveal does", await until(() => stage.evaluate(() => /ZEBRA/.test(document.body.innerText) && !!document.querySelector(".correct"))));
    await screen(stage, page, "lecture-answer", "projector");
    check("lecture: the phone says how it went", await says(p, /Correct!.*ZEBRA/));
    await tell("open", { id: "feel" }); await phase("question"); await tell("close"); await phase("votes");
    await screen(stage, page, "lecture-poll", "projector");
    await tell("finish");
    check("lecture: phones are thanked", await says(p, /Thanks for taking part/));
    const list = await (await fetch(`${URL_}/api/reports`)).json();
    const mine = list.find((g) => g.title === "Thresholds");
    const csv = mine ? await (await fetch(`${URL_}/api/reports/${mine.id}/participation`)).text() : "";
    check("lecture: the report credits who answered", /1002,Alan Turing,1,1/.test(csv), csv);
  } finally { slides.close(); }
}

// ---------- the editor ----------
async function editor(browser) {
  await put(`quiz/${TAG}`, { title: "Browser test", questions: [
    { type: "choice", text: "First", choices: ["a", "b"], answer: 0 }, { type: "poll", text: "Second", choices: ["a", "b"] }] });
  const p = await open(browser, "edit.html", DESK, "editor");
  p.on("dialog", (d) => d.accept());
  await until(async () => /Browser test/.test(await textOf(p, "#quizList")));
  await screen(p, p, "editor-list", "desk");
  await p.evaluate(() => /** @type {any} */ ([...document.querySelectorAll("#quizList .card, #quizList .cardmain")].find((c) => /Browser test/.test(c.textContent))?.querySelector("a, button") ?? [...document.querySelectorAll("#quizList a")].find((a) => /Browser test/.test(a.textContent))).click());
  await until(() => p.$$eval(".qcard-edit", (c) => c.length === 2));
  await screen(p, p, "editor-quiz", "desk");
  const order = () => p.$$eval(".qpeek", (e) => e.map((x) => x.textContent).join());
  const press = (label, n = 0) => p.evaluate((l, k) => /** @type {any} */ ([...document.querySelectorAll("button")].filter((b) => b.textContent === l)[k]).click(), label, n);
  await press("↓ Move down");
  check("editor: reordering moves a question", (await order()) === "Second,First", await order());
  if (await p.$eval("#undoBtn", (b) => !(/** @type {any} */ (b).hidden))) await p.click("#undoBtn");
  check("editor: reordering can be undone", (await order()) === "First,Second", await order());
  if ((await order()) !== "First,Second") await press("↑ Move up", 1);
  await press("Delete");
  await until(async () => (await order()) === "Second");
  await p.click("#undoBtn");
  check("editor: a delete can be undone", (await order()) === "First,Second", await order());
  check("editor: it saves itself and says so", await until(() => p.$eval("#saveBar", (e) => e.classList.contains("saved")), 5000), await textOf(p, "#saveBar"));
  await press("Preview");
  check("editor: preview shows the question", /First/.test(await textOf(p, "#previewBody")));
  await screen(p, p, "editor-preview", "desk");
  await p.click("#closePreview");
  await p.click("#addBtn");
  await screen(p, p, "editor-types", "desk");
  check("editor: every question type is offered with an example", (await p.$$eval(".typecard", (c) => c.filter((x) => x.querySelector(".typeeg")?.textContent).length)) >= 14);
  await p.click("#cancelType");
  await p.click("#backLink");
  await p.click("#importBtn");
  await p.type("#importText", "What is 2 + 2?\n3\n*4\n");
  check("editor: pasted questions are recognised", await until(async () => /1 question/.test(await textOf(p, "#importPreview"))), await textOf(p, "#importPreview"));
  await screen(p, p, "editor-import", "desk");
  await p.click("#cancelImport");
  await p.click("#newRosterBtn");
  await screen(p, p, "editor-roster", "desk");
  await p.goto(`${URL_}/host.html`); await p.setViewport(PROJECTOR);
  await p.click("#quickBtn"); await on(p, "lobby");
  await p.evaluate(() => window.eval("openComposer")());
  await screen(p, p, "host-composer", "desk");
  const still = await open(browser, "host.html", PROJECTOR, "reduced motion");
  await still.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  check("motion stops when the system asks", await still.evaluate(() => {
    const c = document.createElement("div"); c.className = "podium-col"; document.body.appendChild(c);
    return parseFloat(getComputedStyle(c).transitionDuration) < 0.01;
  }));
}

// ---------- run ----------
const server = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server.js"], {
  cwd: ROOT, env: { ...process.env, PORT: String(PORT), TIGERQUIZ_DATA: DATA }, stdio: ["ignore", "ignore", "inherit"],
});
const PARTS = { game, homework, lecture, editor };
const only = DOCS ? "game" : arg("--only");
let browser;
try {
  if (!(await until(async () => (await fetch(`${URL_}/api/quizzes`)).ok, 15000))) throw new Error("the server did not start");
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ["--no-first-run", "--no-sandbox", `--host-resolver-rules=MAP ${SITE} 127.0.0.1`, "--autoplay-policy=no-user-gesture-required"] });
  await Promise.all(Object.entries(PARTS).filter(([n]) => !only || only === n).map(([n, fn]) => fn(browser).catch((e) => check(`${n} runs to the end`, false, e.stack))));
  check("no script errors anywhere", !errors.length, [...new Set(errors)].slice(0, 8).join("; "));
} finally {
  await browser?.close();
  await fetch(`${URL_}/api/quiz/${TAG}`, { method: "DELETE" }).catch(() => {});
  server.kill("SIGTERM");
  await rm(DATA, { recursive: true, force: true });
}
console.log(`\n${count - fail.length}/${count} passed`);
if (fail.length) { console.log(`FAILED: ${fail.join("; ")}`); process.exit(1); }
