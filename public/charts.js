// How each kind of result is drawn, shared by the host screen and by the panel
// a lecture shows inside its slides. Loaded before host.js and stage.js.
/* exported SYMS, SUMMARY */
const SYMS = ["▲", "◆", "●", "■"];

const SUMMARY = {
  counts: (r, body) => {
    body.className = "bars";
    const s = r.summary;
    const prior = r.priorSummary && r.priorSummary.kind === "counts" ? r.priorSummary.counts : null;
    const max = Math.max(1, ...s.counts, ...(prior || []));
    // which tiles to mark correct: one index, a set of them, or none for a poll
    const right = new Set(r.answer ? (r.answer.indexes ?? [r.answer.index]).filter((v) => v != null) : []);
    s.counts.forEach((n, i) => {
      const was = prior ? prior[i] : null;
      const b = document.createElement("div");
      b.className = "bar" + (right.has(i) ? " correct" : "");
      // bar heights are proportional via flex-grow: spacer takes (max - n), fill takes n
      const ghost = prior
        ? `<div class="track"><div class="spacer" style="flex-grow:${max - was}"></div><div class="fillbar ghost c${i}" style="flex-grow:${was}"></div></div>`
        : "";
      b.innerHTML = `<span class="count">${prior ? `<span class="was">${was}→</span>` : ""}${n}</span>
        <div class="tracks">${ghost}<div class="track"><div class="spacer" style="flex-grow:${max - n}"></div><div class="fillbar c${i}" style="flex-grow:${n}"></div></div></div>
        <div class="label c${i}"><span class="sym">${SYMS[i] ?? i + 1}</span><span class="text"></span></div>`;
      b.querySelector(".text").textContent = s.labels[i] ?? "";
      body.appendChild(b);
    });
    if (prior) {
      const rightIdx = [...right];
      const before = rightIdx.reduce((t, i) => t + prior[i], 0);
      const after = rightIdx.reduce((t, i) => t + s.counts[i], 0);
      const note = document.createElement("p");
      note.className = "shiftnote";
      note.textContent = `Correct: ${before} before discussion, ${after} after`;
      body.parentElement.insertBefore(note, body.nextSibling);
    }
  },

  slider: (r, body) => {
    const s = r.summary;
    const span = Math.max(s.max - s.min, 1e-9);
    const pct = (v) => ((v - s.min) / span) * 100;
    body.className = "sliderresult";
    body.innerHTML = `
      <div class="numberline">
        <div class="axis"></div>
        <div class="marker answer" style="left:${pct(r.answer.value)}%"><span class="flag"></span></div>
      </div>
      <div class="scale"><span></span><span></span></div>
      <p class="answerline">Answer: <strong></strong></p>
      <p class="muted meanline"></p>`;
    const line = body.querySelector(".numberline");
    for (const v of s.values) {
      const d = document.createElement("div");
      d.className = "marker guess";
      d.style.left = `${pct(v)}%`;
      line.appendChild(d);
    }
    body.querySelector(".flag").textContent = r.answer.label;
    body.querySelector(".scale span").textContent = `${s.min}${s.unit ? " " + s.unit : ""}`;
    body.querySelectorAll(".scale span")[1].textContent = `${s.max}${s.unit ? " " + s.unit : ""}`;
    body.querySelector(".answerline strong").textContent = r.answer.label;
    body.querySelector(".meanline").textContent = s.mean == null ? "No guesses" : `${s.values.length} guesses · average ${Math.round(s.mean * 10) / 10}${s.unit ? " " + s.unit : ""}`;
  },

  words: (r, body) => {
    body.className = "cloud";
    const s = r.summary;
    if (!s.words.length) { body.innerHTML = `<p class="muted">No answers</p>`; return; }
    const max = s.words[0].n;
    for (const w of s.words) {
      const span = document.createElement("span");
      span.className = "word";
      // size by frequency, floored so a single mention is still readable
      span.style.fontSize = `${1 + (w.n / max) * 2.2}rem`;
      span.style.opacity = String(0.55 + (w.n / max) * 0.45);
      span.textContent = w.n > 1 ? `${w.text} ×${w.n}` : w.text;
      body.appendChild(span);
    }
    if (r.answer) {
      const p = document.createElement("p");
      p.className = "answerline";
      p.innerHTML = `Answer: <strong></strong>`;
      p.querySelector("strong").textContent = r.answer.label;
      body.appendChild(p);
    }
  },

  order: (r, body) => {
    body.className = "orderlist host result";
    const s = r.summary;
    s.items.forEach((label, pos) => {
      const d = document.createElement("div");
      d.className = "orderitem correct";
      d.innerHTML = `<span class="pos">${pos + 1}</span><span class="label"></span><span class="tally"></span>`;
      d.querySelector(".label").textContent = label;
      d.querySelector(".tally").textContent = `${s.perSlot[pos]} right`;
      body.appendChild(d);
    });
  },

  numbers: (r, body) => {
    const s = r.summary;
    body.className = "numbersresult";
    if (!s.buckets.length) { body.innerHTML = `<p class="muted">No answers</p>`; return; }
    const max = Math.max(1, ...s.buckets.map((b) => b.n));
    const unit = s.unit ? ` ${s.unit}` : "";
    for (const b of s.buckets) {
      const row = document.createElement("div");
      row.className = "dbar" + (b.correct ? " right" : " wrong");
      row.innerHTML = `<div class="dbar-fill" style="width:${(b.n / max) * 100}%"></div><span class="dbar-label"></span><span class="dbar-n"></span>`;
      row.querySelector(".dbar-label").textContent = `${b.value}${unit}${b.correct ? " \u2713" : ""}`;
      row.querySelector(".dbar-n").textContent = String(b.n);
      body.appendChild(row);
    }
    const p = document.createElement("p");
    p.className = "answerline";
    p.innerHTML = `Answer: <strong></strong> <span class="muted meanline"></span>`;
    p.querySelector("strong").textContent = r.answer.label;
    p.querySelector(".meanline").textContent = s.mean == null ? "" : `\u00b7 ${s.count} answers, average ${Math.round(s.mean * 100) / 100}${unit}`;
    body.appendChild(p);
  },

  blanks: (r, body) => {
    const s = r.summary;
    body.className = "blanksresult";
    // the sentence with the right words dropped in
    const sentence = document.createElement("p");
    sentence.className = "blanktext";
    s.parts.forEach((part, i) => {
      sentence.appendChild(document.createTextNode(part));
      if (i < s.blanks.length) {
        const w = document.createElement("strong");
        w.className = "filled";
        w.textContent = s.blanks[i].answer;
        sentence.appendChild(w);
      }
    });
    body.appendChild(sentence);
    s.blanks.forEach((b, i) => {
      const row = document.createElement("div");
      row.className = "blankrow";
      const head = document.createElement("span");
      head.className = "tally";
      head.textContent = `${s.blanks.length > 1 ? `Blank ${i + 1}: ` : ""}${b.right} of ${s.count} right`;
      row.appendChild(head);
      if (b.wrong.length) {
        const alt = document.createElement("span");
        alt.className = "muted";
        alt.textContent = "also wrote " + b.wrong.map((w) => (w.n > 1 ? `${w.text} \u00d7${w.n}` : w.text)).join(", ");
        row.appendChild(alt);
      }
      body.appendChild(row);
    });
  },

  files: (r, body) => {
    body.className = "filesresult";
    const s = r.summary;
    if (!s.files.length) { body.innerHTML = `<p class="muted">Nothing handed in</p>`; return; }
    for (const f of s.files) {
      const a = document.createElement("a");
      a.className = "filecard";
      a.href = `api/uploads/${encodeURIComponent(f.file)}`;
      a.target = "_blank";
      a.rel = "noopener";
      if (String(f.type).startsWith("image/")) {
        const img = document.createElement("img");
        img.src = a.href;
        img.alt = f.name || "";
        img.loading = "lazy";
        a.appendChild(img);
      } else {
        a.appendChild(Object.assign(document.createElement("span"), { className: "fileicon", textContent: "PDF" }));
      }
      a.appendChild(Object.assign(document.createElement("span"), { className: "filename", textContent: f.name || "file" }));
      body.appendChild(a);
    }
  },

  texts: (r, body) => {
    body.className = "textsresult";
    const s = r.summary;
    if (!s.texts.length) { body.innerHTML = `<p class="muted">No answers</p>`; return; }
    for (const t of s.texts) {
      const card = document.createElement("div");
      card.className = "textcard";
      card.textContent = t;
      body.appendChild(card);
    }
  },

  match: (r, body) => {
    body.className = "orderlist host result";
    const s = r.summary;
    s.pairs.forEach((p, i) => {
      const d = document.createElement("div");
      d.className = "orderitem correct";
      d.innerHTML = `<span class="label"></span><span class="tally"></span>`;
      d.querySelector(".label").textContent = `${p.left} \u2192 ${p.right}`;
      d.querySelector(".tally").textContent = `${s.perPair[i]} right`;
      body.appendChild(d);
    });
  },

  hotspot: (r, body) => {
    const s = r.summary;
    body.className = "hotspotresult";
    const box = document.createElement("div");
    box.className = "hotspotbox";
    const img = document.createElement("img");
    img.src = s.image;
    img.alt = "";
    const t = document.createElement("div");
    t.className = "hottarget";
    Object.assign(t.style, { left: `${s.target.x * 100}%`, top: `${s.target.y * 100}%`, width: `${s.target.w * 100}%`, height: `${s.target.h * 100}%` });
    box.append(img, t);
    for (const p of s.points) {
      const d = document.createElement("div");
      d.className = "hotdot " + (p.correct ? "ok" : "bad");
      d.style.left = `${p.x * 100}%`;
      d.style.top = `${p.y * 100}%`;
      box.appendChild(d);
    }
    body.appendChild(box);
    const right = s.points.filter((p) => p.correct).length;
    const p = document.createElement("p");
    p.className = "answerline";
    p.textContent = s.points.length ? `${right} of ${s.points.length} tapped inside the target` : "Nobody tapped";
    body.appendChild(p);
  },

  none: (r, body) => {
    body.className = "waitnote";
    body.innerHTML = `<p class="muted">No answers to show</p>`;
  },
};
