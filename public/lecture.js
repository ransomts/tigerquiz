// Starting a lecture. The slides open this page in its own window because it is
// where the instructor signs in; it creates the lecture and hands the slides
// the key to it. It is not needed again after that.
/* global fromLocalDeck */
/** @param {string} id @returns {any} */
const $ = (id) => document.getElementById(id);
const BASE = location.pathname.replace(/\/[^/]*$/, "");
const socket = io({ path: `${BASE}/socket.io` });
const LAST_ROSTER = "tigerquiz.lectureRoster";
let deck = null;
let slides = null; // origin of the slides that sent it, if they did

function take(d) {
  if (!d || !Array.isArray(d.questions)) { $("err").textContent = "That is not a questions file."; return; }
  deck = d;
  $("err").textContent = "";
  $("deckLine").textContent = `${d.title}: ${d.questions.length} question${d.questions.length === 1 ? "" : "s"}`;
  $("startBtn").disabled = false;
}

window.addEventListener("message", (e) => {
  if (!window.opener || e.source !== window.opener || !fromLocalDeck(e.origin)) return;
  if (e.data?.tq !== "deck") return;
  slides = e.origin;
  $("fileField").hidden = true;
  take(e.data.deck);
});
// carries nothing but the fact that this page has loaded
window.opener?.postMessage({ tq: "lecture-ready" }, "*");

$("deckFile").onchange = async () => {
  const f = $("deckFile").files[0];
  if (!f) return;
  try { take(JSON.parse(await f.text())); } catch { $("err").textContent = "That is not a questions file."; }
};

async function loadRosters() {
  const sel = $("rosterSel");
  try {
    const lists = await fetch("api/rosters").then((r) => { if (!r.ok) throw new Error(); return r.json(); });
    for (const r of lists) sel.add(new Option(`${r.title} (${r.count})`, r.id));
  } catch {
    $("err").textContent = "Could not load your class lists. Reload this page and sign in again.";
  }
  sel.add(new Option("No class list: nicknames, no credit", ""));
  let last = null;
  try { last = localStorage.getItem(LAST_ROSTER); } catch {}
  if (last && [...sel.options].some((o) => o.value === last)) sel.value = last;
  sel.onchange = () => { $("rosterWarn").hidden = sel.value !== ""; };
  sel.onchange();
}
loadRosters();

$("startBtn").onclick = async () => {
  $("startBtn").disabled = true;
  $("err").textContent = "";
  const failed = (msg) => { $("err").textContent = msg; $("startBtn").disabled = false; };
  let key;
  try {
    const r = await fetch("api/host-key");
    if (!r.ok) throw new Error();
    key = (await r.json()).key;
  } catch {
    return failed("Could not start. Reload this page and sign in again.");
  }
  const rosterId = $("rosterSel").value || null;
  socket.emit("host:create", { deck, rosterId, key }, (res) => {
    if (!res.ok) return failed(res.error);
    try { localStorage.setItem(LAST_ROSTER, rosterId ?? ""); } catch {}
    const session = { pin: res.pin, hostToken: res.hostToken };
    if (slides && window.opener) window.opener.postMessage({ tq: "session", session }, slides);
    $("code").value = `${session.pin}.${session.hostToken}`;
    $("codeField").hidden = !!slides;
    $("doneLine").textContent = slides ? `PIN ${res.pin}. Your slides are connected; you can close this window.` : `PIN ${res.pin}.`;
    document.querySelectorAll(".screen").forEach((s) => s.classList.toggle("active", s.id === "done"));
    return undefined;
  });
  return undefined;
};
$("code").onfocus = () => $("code").select();
