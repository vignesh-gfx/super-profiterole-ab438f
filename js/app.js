import { BadFile, makeSafe, scan, warmUp } from "./engine.js";
import { TYPES, risk } from "./detect.js";

const $ = (id) => document.getElementById(id);
let file = null, safe = null, chosen = new Set(), drawn = [], after = false, job = 0;

// Builds elements without innerHTML, because file contents must never run as code.
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.startsWith("on") ? n.addEventListener(k.slice(2), v) : typeof v === "boolean" ? (n[k] = v) : n.setAttribute(k, v);
  n.append(...kids.flat(2).filter((c) => c != null && c !== false));
  return n;
}
const many = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function show(name) {
  for (const s of ["site", "busy", "work"]) $(s).hidden = s !== name;
  $("nav").hidden = name !== "site";
  $("trail").hidden = name === "site"; $("new").hidden = name !== "work";
  const now = name === "work" ? (safe ? 2 : 1) : file ? 2 : 0;
  [...$("trail").children].forEach((n, i) => { n.classList.toggle("past", i < now); i === now ? n.setAttribute("aria-current", "step") : n.removeAttribute("aria-current"); });
  if (name !== "site") $("dock").classList.remove("on");
  document.body.classList.toggle("tool", name === "work");
  scrollTo({ top: 0, behavior: "instant" });
}
const say = (t) => { const n = $("busy-text"); n.textContent = t; if (!still.matches) n.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], 250); };
// Plays the entrance once per result; later ticks and clicks redraw without it.
let timer;
function enter() { $("work").classList.add("enter"); clearTimeout(timer); timer = setTimeout(() => $("work").classList.remove("enter"), 1500); render(); countUp(); }
function countUp() {
  if (still.matches) return;
  const nodes = [...$("panel").querySelectorAll(".score b")].map((n) => [n, +n.textContent]), from = safe ? file.risk.score : 0, t0 = performance.now();
  if (safe) nodes.shift(); // the first number is the old score and stays put
  const step = (t) => { const p = Math.min(1, Math.max(0, (t - t0) / 900)), e = 1 - (1 - p) ** 3; for (const [n, to] of nodes) n.textContent = Math.round(from + (to - from) * e); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

// ----------------------------------------------------------------- home page
const still = matchMedia("(prefers-reduced-motion: reduce)");
{
  // The lens: a second copy of the form, clipped to a circle, shows what LeakLens sees.
  const rows = [["Name", "Anjali Nair", "person"], ["Aadhaar", "9999 4105 7058", "aadhaar"], ["Phone", "98470 12345", "phone"], ["Account", "302145678901", "account"], ["Password", "Monsoon@2026", "password"], ["Home town", "Thrissur", "location"]];
  const sheet = (seen) => [el("h2", {}, "Hostel application"), el("dl", {}, rows.map(([k, v, t]) => [el("dt", {}, k), el("dd", {}, el("span", { class: seen ? TYPES[t][1] : "" }, v))]))];
  $("paper").append(...sheet(false)); $("seen").append(...sheet(true));
  const spots = [...$("paper").querySelectorAll("dd span")], stage = $("stage");
  let raf = 0, held = false;
  const stamp = () => { const r = risk(rows.filter((_, i) => !spots[i].classList.contains("off")).map((x) => x[2])); $("stamp").textContent = `Risk score ${r.score} of 100`; };
  const move = (x, y) => {
    const s = stage.getBoundingClientRect(), r = $("lens").offsetWidth / 2;
    if (!s.width) return; // the home page is hidden
    x = Math.min(s.width - r + 4, Math.max(r - 4, x)); // keeps the lens on the sheet
    stage.style.setProperty("--x", (x / s.width) * 100 + "%"); stage.style.setProperty("--y", (y / s.height) * 100 + "%");
    for (const n of spots) { const b = n.getBoundingClientRect(); if (Math.hypot(b.left + b.width / 2 - s.left - x, b.top + b.height / 2 - s.top - y) < 46) n.classList.add("off"); }
    stamp();
  };
  const play = () => {
    cancelAnimationFrame(raf); held = false;
    spots.forEach((n) => n.classList.remove("off")); stamp();
    const s = stage.getBoundingClientRect(), at = spots.map((n) => { const b = n.getBoundingClientRect(); return [b.left + b.width / 2 - s.left, b.top + b.height / 2 - s.top]; });
    if (still.matches) { at.slice(0, 3).forEach((p) => move(...p)); return; }
    const path = [[s.width * 0.86, s.height * 0.1], ...at, [s.width * 0.84, s.height * 0.8]], t0 = performance.now() + 700;
    const step = (t) => {
      const p = Math.max(0, (t - t0) / 750), i = Math.min(path.length - 2, Math.floor(p)), f = Math.min(1, p - i), e = f * f * (3 - 2 * f);
      move(path[i][0] + (path[i + 1][0] - path[i][0]) * e, path[i][1] + (path[i + 1][1] - path[i][1]) * e);
      if (!held && p < path.length - 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  stage.addEventListener("pointermove", (e) => { held = true; const s = stage.getBoundingClientRect(); move(e.clientX - s.left, e.clientY - s.top); });
  $("replay").onclick = play;
  (document.fonts?.ready ?? Promise.resolve()).then(play);
  for (const [src, title, text] of [["chat-screenshot.jpg", "Chat screenshot", "Aadhaar, card and password in a chat, plus a hidden GPS tag"], ["scholarship-form.png", "Scholarship form", "ID, bank details and a payment QR code"], ["suspicious-qr.png", "Parcel notice", "A QR code that leads to a risky link"]])
    $("shots").append(el("button", { type: "button", class: "glass", "data-sample": src, onclick: async () => {
      try { const r = await fetch("samples/" + src); if (!r.ok) throw 0; const b = await r.blob(); open(new File([b], src, { type: b.type })); }
      catch { fail("The sample could not be loaded. Check your connection and try again."); }
    } }, el("div", {}, el("img", { src: "samples/" + src, alt: "", loading: "lazy" })), el("b", {}, title), el("span", {}, text)));
}

function fail(text) { show("site"); $("error").textContent = text; $("error").hidden = false; $("error").scrollIntoView({ block: "center" }); }
function message(e) { if (e instanceof BadFile) return e.message; console.error(e); return "LeakLens could not finish checking this file, so treat it as unchecked. Reload the page and try again."; }

async function open(f) {
  if (!$("busy").hidden) return;
  $("error").hidden = true;
  if (f.size > 25 * 1024 * 1024) return fail("This file is larger than 25 MB.");
  file = safe = null;
  $("busy-title").textContent = "Checking " + f.name;
  say("Loading the text reader. The first time takes a little longer.");
  show("busy");
  const mine = ++job;
  try {
    const r = await scan(f, say);
    if (mine !== job) return;
    file = { ...r, name: f.name };
    chosen = new Set(r.findings.filter((x) => x.selected).map((x) => x.id));
    drawn = []; safe = null; after = false; zoom(0); view("list");
    drawing(false);
    $("filename").textContent = f.name;
    show("work"); enter();
  } catch (e) { if (mine === job) fail(message(e)); }
}
async function redact() {
  $("busy-title").textContent = "Making the safe copy"; say(""); show("busy");
  const mine = ++job;
  try {
    const r = await makeSafe(file, chosen, drawn, say);
    if (mine !== job) return;
    safe = r; after = true; view("list"); drawing(false); show("work"); enter();
  } catch (e) {
    if (mine !== job) return;
    show("work"); render();
    $("panel").firstChild.prepend(el("p", { class: "error", role: "alert" }, "The safe copy could not be made. Do not share the original."));
    console.error(e);
  }
}

// ------------------------------------------------------------------- preview
function render() { pages(); panel(); }
function pages() {
  $("compare").hidden = !safe;
  for (const b of $("compare").children) b.setAttribute("aria-pressed", String((b.dataset.show === "after") === after));
  $("draw").hidden = !!safe || file.doc.kind === "text"; $("zoom").hidden = file.doc.kind === "text";
  $("views").firstElementChild.textContent = safe ? "Result" : `Findings (${file.findings.length})`;
  const doc = after ? safe.scan.doc : file.doc;
  if (doc.kind === "text") {
    const sheet = el("div", { class: "sheet" }), text = doc.layers[0].text;
    let at = 0;
    if (!after) for (const f of [...file.findings].sort((a, b) => a.span[0] - b.span[0])) { sheet.append(text.slice(at, f.span[0]), mark(f, text.slice(...f.span))); at = f.span[1]; }
    sheet.append(text.slice(at));
    return $("pages").replaceChildren(sheet);
  }
  $("pages").replaceChildren(...doc.pages.map((c, n) => {
    c.setAttribute("role", "img"); c.setAttribute("aria-label", `Page ${n + 1} of the ${after ? "safe copy" : "original"}`);
    const page = el("div", { class: "page", "data-page": String(n) }, c);
    if (!after) {
      for (const f of file.findings) if (f.page === n) for (const [x0, y0, x1, y1] of f.boxes) page.append(place(mark(f), [x0 / c.width, y0 / c.height, (x1 - x0) / c.width, (y1 - y0) / c.height]));
      drawn.forEach((d, i) => d.page === n && page.append(place(el("button", { type: "button", class: "mark hand", "aria-label": "Area hidden by hand, remove", title: "Select to remove", disabled: !!safe, onclick: () => { drawn.splice(i, 1); render(); } }), [d.x, d.y, d.w, d.h])));
      page.addEventListener("pointerdown", startDraw);
    }
    else if ($("work").classList.contains("enter") && !still.matches) { // the original wipes away to show the safe copy
      const old = file.doc.pages[n], cover = el("div", { class: "cover", "aria-hidden": "true" }, old);
      cover.addEventListener("animationend", () => cover.remove(), { once: true });
      page.append(cover);
    }
    return page;
  }));
  $("pages").querySelectorAll("[data-id]").forEach((m, i) => m.style.setProperty("--i", Math.min(i, 14)));
}
function place(n, [x, y, w, h]) { Object.assign(n.style, { left: x * 100 + "%", top: y * 100 + "%", width: `calc(${w * 100}% + 4px)`, height: `calc(${h * 100}% + 4px)` }); return n; }
function mark(f, text) {
  const on = chosen.has(f.id);
  return el("button", { type: "button", "data-id": String(f.id), class: `found ${text == null ? "mark " : ""}${f.severity}${on ? " on" : ""}`, title: f.label, "aria-label": `${f.label}, ${on ? "will be hidden" : "will stay visible"}`, "aria-pressed": String(on), disabled: !!safe,
    onclick: () => toggle(f.id), onmouseenter: () => hot(f.id, true), onmouseleave: () => hot(f.id, false) }, text);
}
const hot = (id, on) => $("pages").querySelectorAll(`[data-id="${id}"]`).forEach((n) => n.classList.toggle("hot", on));
let wait;
function reveal(id) { // brings a finding into view in the document when it is off screen
  const box = $("pages"), m = box.querySelector(`[data-id="${id}"]`);
  if (!m || !box.clientHeight) return;
  const a = m.getBoundingClientRect(), b = box.getBoundingClientRect();
  if (a.top < b.top || a.bottom > b.bottom || a.left < b.left || a.right > b.right) box.scrollBy({ top: a.top - b.top - b.height / 2, left: a.left - b.left - b.width / 2, behavior: still.matches ? "auto" : "smooth" });
}
const ZOOMS = [1, 1.5, 2, 3];
let level = 0;
function zoom(n) {
  const box = $("pages"), y = (box.scrollTop + box.clientHeight / 2) / box.scrollHeight, x = (box.scrollLeft + box.clientWidth / 2) / box.scrollWidth;
  level = Math.min(ZOOMS.length - 1, Math.max(0, n)); box.style.setProperty("--zoom", ZOOMS[level]); $("zoom-value").textContent = ZOOMS[level] * 100 + "%";
  const [out, more] = $("zoom").querySelectorAll("button"); out.disabled = !level; more.disabled = level === ZOOMS.length - 1;
  if (box.scrollHeight) box.scrollTo({ top: y * box.scrollHeight - box.clientHeight / 2, left: x * box.scrollWidth - box.clientWidth / 2, behavior: "instant" });
}
function view(name) { $("work").dataset.view = name; for (const b of $("views").children) b.setAttribute("aria-pressed", String(b.dataset.view === name)); } // small screens show one side at a time
function toggle(id) { chosen.has(id) ? chosen.delete(id) : chosen.add(id); refresh(); }
function refresh() { // keeps scroll position and keyboard focus
  $("work").classList.remove("enter");
  const a = document.activeElement, id = a?.closest?.("[data-id]")?.dataset.id, inPanel = $("panel").contains(a), top = $("panel").firstChild.scrollTop, open = $("panel").querySelector("details")?.open;
  for (const n of $("pages").querySelectorAll("[data-id]")) { const on = chosen.has(+n.dataset.id); n.classList.toggle("on", on); n.setAttribute("aria-pressed", String(on)); }
  panel();
  $("panel").firstChild.scrollTop = top;
  if (open) $("panel").querySelector("details").open = true;
  if (inPanel && id) $("panel").querySelector(`[data-id="${id}"] input`)?.focus({ preventScroll: true });
}
function drawing(on) { document.body.classList.toggle("drawing", on); $("draw").setAttribute("aria-pressed", String(on)); $("draw").textContent = on ? "Done" : "Hide an area"; $("hint").hidden = !on; }
function startDraw(e) {
  if (!document.body.classList.contains("drawing") || e.button || e.target.closest(".hand")) return;
  e.preventDefault();
  const page = e.currentTarget, r = page.getBoundingClientRect(), clamp = (v) => Math.min(1, Math.max(0, v));
  const at = (v) => [clamp((v.clientX - r.left) / r.width), clamp((v.clientY - r.top) / r.height)], [x0, y0] = at(e), ghost = page.appendChild(el("div", { class: "mark hand" }));
  let b = [x0, y0, 0, 0];
  const move = (v) => { const [x, y] = at(v); b = [Math.min(x, x0), Math.min(y, y0), Math.abs(x - x0), Math.abs(y - y0)]; place(ghost, b); };
  const stop = (v) => {
    page.removeEventListener("pointermove", move); page.removeEventListener("pointerup", stop); page.removeEventListener("pointercancel", stop); ghost.remove();
    if (v.type === "pointerup" && b[2] * r.width > 5 && b[3] * r.height > 5) drawn.push({ page: +page.dataset.page, x: b[0], y: b[1], w: b[2], h: b[3] });
    render();
  };
  page.setPointerCapture(e.pointerId);
  page.addEventListener("pointermove", move); page.addEventListener("pointerup", stop); page.addEventListener("pointercancel", stop);
}

// --------------------------------------------------------------------- panel
const panel = () => $("panel").replaceChildren(...(safe ? done() : review()));
const score = (r) => el("div", { class: "score " + r.band }, el("b", {}, String(r.score)), el("span", {}, r.band === "None" ? "No risk found" : r.band + " risk"));
const counts = (o) => Object.entries(o).map(([k, v]) => el("div", { class: "count" }, el("span", {}, k), el("span", {}, String(v))));

function review() {
  const { risk: r, findings, metadata } = file, all = findings.every((f) => chosen.has(f.id));
  const body = el("div", { class: "body" }, score(r),
    r.parts.length > 0 && [el("div", { class: "meter", role: "img", "aria-label": `Risk score ${r.score} out of 100` }, r.parts.map((p) => { const i = el("i", { class: p.severity }); i.style.width = p.points + "%"; return i; })),
      el("details", {}, el("summary", {}, "How this score adds up"), counts(Object.fromEntries(r.parts.map((p) => [p.count > 1 ? `${p.label} × ${p.count}` : p.label, p.points]))))],
    el("div", { class: "row" }, el("h2", {}, findings.length ? `Found ${many(findings.length, "item")}` : "Nothing sensitive found"),
      findings.length > 0 && el("button", { class: "link", type: "button", onclick: () => { chosen = new Set(all ? [] : findings.map((f) => f.id)); refresh(); } }, all ? "Clear all" : "Select all")),
    el("p", { class: "muted" }, findings.length ? "Ticked items will be blacked out." : "Automatic checks can miss things, so look over the file yourself too."),
    ["high", "medium", "low"].map((s) => { const group = findings.filter((f) => f.severity === s); return group.length > 0 && el("section", { class: "group" }, el("h3", {}, el("i", { class: s }), s[0].toUpperCase() + s.slice(1) + " risk"),
      group.map((f) => el("label", { class: "item", "data-id": String(f.id), onmouseenter: () => { hot(f.id, true); wait = setTimeout(reveal, 350, f.id); }, onmouseleave: () => { clearTimeout(wait); hot(f.id, false); } },
        el("input", { type: "checkbox", id: "f" + f.id, checked: chosen.has(f.id), onchange: () => { toggle(f.id); reveal(f.id); } }),
        el("strong", {}, f.label), f.masked && el("em", {}, f.masked), el("small", {}, f.reason + (file.doc.pages.length > 1 ? `, page ${f.page + 1}` : ""))))); }),
    el("h2", {}, "Hidden metadata"),
    metadata.length ? [el("dl", { class: "kv" }, metadata.map((m) => [el("dt", {}, m.label), el("dd", { class: m.sensitive ? "bad" : "" }, m.value)])), el("p", { class: "muted" }, "All of this is removed from the safe copy.")] : el("p", { class: "muted" }, "None found in this file."));
  const n = chosen.size + drawn.length;
  return [body, el("div", { class: "foot" }, findings.length > 0 && el("p", { class: "after" }, "Score after hiding", el("b", {}, String(risk(findings.filter((f) => !chosen.has(f.id)).map((f) => f.type)).score))), el("button", { class: "btn main", id: "make", type: "button", onclick: redact, disabled: !n && !metadata.length }, n ? `Hide ${many(n, "item")} and make safe copy` : "Remove metadata and make safe copy"))];
}

const RESULT = {
  passed: ["Second scan passed", "The safe copy was opened again, and none of the items you chose to hide were found."],
  partial: ["Look before you share", "The hidden items are gone, but the second scan noticed something new."],
  failed: ["Do not share this copy", "Something you chose to hide can still be found, so the download is blocked."],
};
function done() {
  const arrow = new DOMParser().parseFromString('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 16" role="img" aria-label="to"><path d="M0 8h25M18 1l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.5"/></svg>', "image/svg+xml").documentElement;
  const [title, text] = RESULT[safe.status], removed = { ...safe.removed, ...(safe.drawn && { "Areas hidden by hand": safe.drawn }), ...(file.metadata.length && { "Metadata fields removed": file.metadata.length }) };
  return [el("div", { class: "body" }, el("div", { class: "result " + safe.status, role: "status" }, el("h2", {}, title), el("p", {}, text)),
    safe.leaks.map((l) => el("p", { class: "notice" }, "Still in the copy: " + l)),
    safe.fresh.map((f) => el("p", { class: "notice" }, `New in the second scan: ${f.label} (${f.masked || f.reason}). Check it in the safe copy.`)),
    el("div", { class: "shift" }, score(file.risk), arrow, score(safe.risk)), el("h2", {}, "Hidden or removed"), counts(removed),
    Object.keys(safe.kept).length > 0 && [el("h2", {}, "Still visible, by your choice"), counts(safe.kept)]),
  el("div", { class: "foot" }, el("p", { class: "muted", id: "saved", role: "status" }), safe.status !== "failed" && el("button", { class: "btn main", id: "get-copy", type: "button", onclick: () => save(stem() + "-safe" + file.doc.ext, safe.blob) }, "Download safe copy"),
    el("button", { class: "btn", id: "get-report", type: "button", onclick: () => save(stem() + "-report.html", new Blob([report()], { type: "text/html" })) }, "Download report"),
    el("button", { class: "link", type: "button", onclick: () => { safe = null; after = false; show("work"); render(); } }, "Change what is hidden"))];
}
const stem = () => file.name.replace(/\.[^.]+$/, "");

// Inside claude.ai the page asks the viewer first; on any other host this is an ordinary download.
const saver = window.claude?.use ? window.claude.use("downloads").catch(() => null) : null;
async function save(filename, data) {
  const note = $("saved");
  try {
    if (saver) {
      note.textContent = "Preparing the download…";
      const d = await Promise.race([saver, new Promise((r) => setTimeout(r, 8000, null))]);
      if (!d) { note.textContent = "Downloads are not available in this view. Open the site from its own address to save the file."; return; }
      await d.save({ filename, data });
    } else {
      const a = el("a", { href: URL.createObjectURL(data), download: filename });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
    note.textContent = `Saved ${filename}.`;
  } catch { note.textContent = "The file was not saved. Select the button to try again."; }
}
function report() {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const table = (head, rows, none) => rows.length ? `<table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>` : `<p>${none}</p>`;
  const notes = [...safe.leaks.map((l) => "Still found: " + l), ...safe.fresh.map((f) => `New in the second scan: ${f.label}`), ...(safe.drawn ? [`${safe.drawn} area(s) hidden by hand.`] : [])];
  return `<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>LeakLens report</title><style>body{font:15px/1.55 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;color:#111}h2{font-size:18px;margin-top:28px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:7px 10px 7px 0;border-bottom:1px solid #ccc;vertical-align:top}</style>
<h1>LeakLens security report</h1><p>${esc(file.name)}, ${esc(new Date().toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short" }))}</p>
<p>Risk before: <b>${file.risk.score}</b> (${file.risk.band}). Risk after: <b>${safe.risk.score}</b> (${safe.risk.band}).</p><h2>${RESULT[safe.status][0]}</h2><p>${RESULT[safe.status][1]}</p>${notes.map((n) => `<p>${esc(n)}</p>`).join("")}
<h2>What was found</h2>${table(["Type", "Value (masked)", "Page", "Why it was flagged", "Action"], file.findings.map((f) => [f.label, f.masked, f.page + 1, f.reason, chosen.has(f.id) ? "Hidden" : "Kept"]), "Nothing sensitive was found.")}
<h2>Metadata removed</h2>${table(["Field", "Value"], file.metadata.map((m) => [m.label, m.sensitive ? "Removed" : m.value]), "The file had no hidden metadata.")}
<h2>How the score adds up</h2>${table(["Kind of data", "Count", "Points"], file.risk.parts.map((p) => [p.label, p.count, p.points]), "No risk was found.")}
<p>Automatic detection can miss things. Look at the safe copy before you share it.</p></html>`;
}

// -------------------------------------------------------------------- events
function goHome() { job++; file = safe = null; $("pages").replaceChildren(); $("panel").replaceChildren(); $("error").hidden = true; drawing(false); show("site"); $("replay").click(); }
$("new").onclick = goHome;
$("cancel").onclick = () => { if (!file) return goHome(); job++; show("work"); render(); };
$("views").onclick = (e) => { if (e.target.dataset.view) view(e.target.dataset.view); };
$("zoom").onclick = (e) => { if (e.target.dataset.step) zoom(level + +e.target.dataset.step); };
addEventListener("keydown", (e) => { if (e.key === "Escape") drawing(false); });
const pick = (l) => l?.[0] && open(l[0]);
$("home").onclick = goHome;
$("choose").onclick = $("again").onclick = $("dock").onclick = (e) => { e.stopPropagation(); $("file").click(); };
$("drop").onclick = (e) => { if (e.target !== $("file")) $("file").click(); };
{ // Scroll animations on the home page
  new IntersectionObserver(([e]) => { // the button moves into the top bar once the big one is out of sight
    const on = !e.isIntersecting && !$("site").hidden;
    $("dock").classList.toggle("on", on); $("dock").tabIndex = on ? 0 : -1; $("dock").setAttribute("aria-hidden", String(!on));
  }, { rootMargin: "-64px 0px 0px" }).observe($("choose"));
  const links = [...$("nav").children], spy = new IntersectionObserver((list) => { for (const e of list) links.find((a) => a.hash === "#" + e.target.id).classList.toggle("here", e.isIntersecting); }, { rootMargin: "-45% 0px -54% 0px" });
  for (const a of links) spy.observe(document.querySelector(a.hash));
  if (!still.matches) {
    const seen = new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting || e.boundingClientRect.top < 0) { e.target.classList.remove("wait"); seen.unobserve(e.target); } }, { rootMargin: "0px 0px -8% 0px" });
    for (const group of [["#site section:not(.hero) > h2"], [".shots button"], [".steps"], [".steps li"], [".finds"], [".finds div"], [".limits li"], [".limits p"]])
      document.querySelectorAll(group[0]).forEach((n, i) => { n.style.setProperty("--n", group[0].endsWith("h2") ? 0 : i); n.classList.add("reveal"); if (n.getBoundingClientRect().top > innerHeight) n.classList.add("wait"); seen.observe(n); });
    const steps = document.querySelector(".steps");
    let due = false;
    const line = () => { due = false; const r = steps.getBoundingClientRect(); steps.style.setProperty("--p", Math.min(1, Math.max(0, (innerHeight * 0.9 - r.top) / (innerHeight * 0.55))).toFixed(3)); };
    addEventListener("scroll", () => { if (!due) { due = true; requestAnimationFrame(line); } }, { passive: true });
    line();
  }
}
$("choose").addEventListener("pointerenter", warmUp, { once: true });
$("file").onchange = (e) => { pick(e.target.files); e.target.value = ""; };
$("draw").onclick = () => drawing(!document.body.classList.contains("drawing"));
$("compare").onclick = (e) => { if (e.target.dataset.show) { after = e.target.dataset.show === "after"; $("work").classList.remove("enter"); pages(); } };
addEventListener("dragover", (e) => { e.preventDefault(); $("drop").classList.add("over"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) $("drop").classList.remove("over"); });
addEventListener("drop", (e) => { e.preventDefault(); $("drop").classList.remove("over"); pick([...e.dataTransfer.files]); });
addEventListener("paste", (e) => { if (!$("site").hidden) pick([...e.clipboardData.files]); });
