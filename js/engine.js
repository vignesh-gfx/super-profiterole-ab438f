// Opens a file, scans it, and builds a safe copy. Everything happens in this browser tab.
import { TYPES, addRepeats, classifyQr, detect, finder, mask, normal, risk } from "./detect.js";

const here = (p) => new URL("../" + p, import.meta.url).href;
const MAX_PAGES = 15, BAR = "█".repeat(8);
export class BadFile extends Error {}

const scripts = {};
const script = (p) => (scripts[p] ??= new Promise((ok, no) => {
  const s = Object.assign(document.createElement("script"), { src: here(p), onload: ok, onerror: () => { delete scripts[p]; no(new Error("A part of LeakLens did not load. Check your connection and try again.")); } });
  document.head.append(s);
}));
function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
const pen = (c) => c.getContext("2d", { willReadFrequently: true });
const toBlob = (c, type, q) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("The safe copy could not be made."))), type, q));

// ----------------------------------------------------------------------- OCR
let reader;
function ocr() {
  return (reader ??= (async () => {
    const [, data] = await Promise.all([script("vendor/tesseract.js"), import("../vendor/eng.js")]);
    const bytes = Uint8Array.from(atob(data.default), (c) => c.charCodeAt(0));
    // tesseract.js 7.0.0 reads `data` twice: first as the file, then (a slip in the library) as the language name.
    let reads = 0;
    const eng = { code: "eng", get data() { return reads++ ? "eng" : bytes; } };
    return new Promise((ok, no) => {
      setTimeout(no, 60000, new Error("The text reader did not start."));
      Tesseract.createWorker([eng], 1, { workerPath: here("vendor/tesseract-worker.js"), corePath: here("vendor").replace(/\/$/, ""), cacheMethod: "none", gzip: false, errorHandler: no }).then(ok, no);
    });
  })().catch((e) => { reader = null; throw e; }));
}
export const warmUp = () => ocr().catch(() => {});

function resized(src, target) {
  const k = Math.min(3, Math.max(0.2, target / Math.max(src.width, src.height)));
  const c = canvas(src.width * k, src.height * k), p = pen(c);
  p.imageSmoothingQuality = "high";
  p.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// Dark text on plain white, whatever the original colours: subtracts a local background.
function evenBackground(c) {
  const w = c.width, h = c.height, p = pen(c), img = p.getImageData(0, 0, w, h), px = img.data, g = new Uint8Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) hist[(g[i] = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8)]++;
  let mid = 0;
  for (let n = 0; (n += hist[mid]) < g.length / 2;) mid++;
  if (mid < 110) for (let i = 0; i < g.length; i++) g[i] = 255 - g[i];
  const a = new Uint8Array(g.length), b = new Uint8Array(g.length);
  const widen = (from, to, step, len, lines, jump) => { // brightest of 7 neighbours
    for (let l = 0; l < lines; l++) for (let i = 0; i < len; i++) {
      let m = 0;
      for (let k = Math.max(0, i - 3); k <= Math.min(len - 1, i + 3); k++) m = Math.max(m, from[l * jump + k * step]);
      to[l * jump + i * step] = m;
    }
  };
  widen(g, a, 1, w, h, w); widen(a, b, w, h, w, 1);
  const r = Math.max(7, Math.round(Math.max(w, h) / 80));
  for (let y = 0; y < h; y++) { // sliding median
    const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
    hist.fill(0);
    let count = 0, below = 0, med = 0;
    const put = (x, d) => { for (let k = y0; k <= y1; k++) { const v = b[k * w + x]; hist[v] += d; count += d; if (v < med) below += d; } };
    for (let x = 0; x < Math.min(r, w); x++) put(x, 1);
    for (let x = 0; x < w; x++) {
      if (x + r < w) put(x + r, 1);
      if (x - r - 1 >= 0) put(x - r - 1, -1);
      while (below > count / 2) below -= hist[--med];
      while (below + hist[med] <= count / 2) below += hist[med++];
      a[y * w + x] = med;
    }
  }
  for (let i = 0; i < g.length; i++) {
    const v = Math.max(0, Math.min(255, ((255 - Math.abs(g[i] - a[i]) - 90) * 255) / 155));
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v; px[i * 4 + 3] = 255;
  }
  p.putImageData(img, 0, 0);
  return c;
}

// Two readings at different sizes. Either one can skip a line; together they rarely do.
async function readWords(src) {
  const worker = await ocr(), out = [];
  for (const c of [evenBackground(resized(src, 1500)), resized(src, 2000)]) {
    const k = c.width / src.width;
    const { data } = await worker.recognize(c, {}, { text: false, blocks: true });
    out.push((data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
      .filter((w) => w.confidence > 15 && w.text.trim())
      .map((w) => ({ text: w.text.trim(), box: [w.bbox.x0 / k, w.bbox.y0 / k, w.bbox.x1 / k, w.bbox.y1 / k] })));
  }
  return out;
}

async function readQrs(src) {
  await script("vendor/jsqr.js");
  const c = resized(src, Math.min(1600, Math.max(src.width, src.height) * 2)), p = pen(c), k = c.width / src.width, out = [];
  while (out.length < 6) {
    const q = jsQR(p.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    if (!q) break;
    const L = q.location, xs = [L.topLeftCorner.x, L.topRightCorner.x, L.bottomLeftCorner.x, L.bottomRightCorner.x], ys = [L.topLeftCorner.y, L.topRightCorner.y, L.bottomLeftCorner.y, L.bottomRightCorner.y];
    const pad = (Math.max(...xs) - Math.min(...xs)) * 0.04;
    const b = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
    out.push({ data: q.data, box: b.map((v) => v / k) });
    p.fillStyle = "#fff"; p.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); // cover it, then look for another
  }
  return out;
}

// ------------------------------------------------------------ text positions
// Rebuilds reading order row by row, so a label and the value beside it end up together.
function layer(page, source, words) {
  const rows = [];
  for (const w of [...words].sort((a, b) => a.box[1] + a.box[3] - b.box[1] - b.box[3])) {
    const mid = (w.box[1] + w.box[3]) / 2, h = w.box[3] - w.box[1], r = rows.at(-1);
    if (r && Math.abs(mid - r.mid) < 0.5 * Math.min(h, r.h)) r.words.push(w);
    else rows.push({ mid, h: Math.max(1, h), words: [w] });
  }
  let text = "";
  const where = [];
  rows.forEach((row, n) => {
    let prev = null;
    for (const w of row.words.sort((a, b) => a.box[0] - b.box[0])) {
      if (prev != null) { text += w.box[0] - prev > 1.5 * row.h ? "\t" : " "; where.push(null); }
      const [x0, y0, x1, y1] = w.box, len = w.text.length;
      for (let i = 0; i < len; i++) {
        text += w.text[i];
        const a = w.cuts ? w.cuts[i] : i / len, b = w.cuts ? w.cuts[i + 1] : (i + 1) / len;
        where.push([n, x0 + a * (x1 - x0), y0, x0 + b * (x1 - x0), y1]);
      }
      prev = x1;
    }
    text += "\n"; where.push(null);
  });
  return { page, source, text, where };
}
function boxesOf(l, start, end) {
  const lines = new Map();
  for (const w of l.where.slice(start, end)) if (w) {
    const b = lines.get(w[0]);
    lines.set(w[0], b ? [Math.min(b[0], w[1]), Math.min(b[1], w[2]), Math.max(b[2], w[3]), Math.max(b[3], w[4])] : w.slice(1));
  }
  return [...lines.values()];
}
function overlap(a, b) {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 && w * h > 0.4 * Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]));
}

// --------------------------------------------------------------- file types
const item = (label, value, sensitive = false, kind = "info") => ({ label, value: String(value).slice(0, 200), sensitive, kind });

async function imageMetadata(file) {
  await script("vendor/exifr.js");
  let m;
  try { m = await exifr.parse(file, { tiff: true, exif: true, gps: true, xmp: true, iptc: true, icc: false, jfif: false, ihdr: false }); } catch { return []; }
  if (!m) return [];
  const out = [];
  if (m.latitude != null) out.push(item("GPS location", `${m.latitude.toFixed(5)}, ${m.longitude.toFixed(5)}`, true, "gps"));
  for (const [key, label, sensitive] of [["Make", "Camera maker"], ["Model", "Camera model"], ["Software", "Software"], ["DateTimeOriginal", "Taken on", true], ["Artist", "Artist", true],
    ["Copyright", "Copyright", true], ["ImageDescription", "Description", true], ["OwnerName", "Camera owner", true], ["SerialNumber", "Camera serial number", true], ["creator", "Creator", true]]) {
    const v = m[key];
    if (v) out.push(item(label, v instanceof Date ? v.toLocaleString("en-IN") : typeof v === "object" ? JSON.stringify(v) : v, !!sensitive, key === "Artist" || key === "OwnerName" ? "person" : "info"));
  }
  return out.length ? out : [item("Hidden photo data", "Present")];
}

async function openImage(file, say) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch { throw new BadFile("This image is damaged or in a format your browser cannot open. Try saving it as JPG or PNG."); }
  const c = canvas(bmp.width, bmp.height), p = pen(c);
  p.fillStyle = "#fff"; p.fillRect(0, 0, c.width, c.height); p.drawImage(bmp, 0, 0);
  const metadata = await imageMetadata(file);
  say("Reading the text in the image");
  return { kind: "image", pages: [c], metadata, notices: [], qrs: (await readQrs(c)).map((q) => ({ ...q, page: 0 })), layers: (await readWords(c)).map((w) => layer(0, "ocr", w)),
    ext: file.type === "image/jpeg" ? ".jpg" : ".png" };
}

let pdfjs;
async function openPdf(file, say) {
  pdfjs ??= await import("../vendor/pdf.js");
  pdfjs.GlobalWorkerOptions.workerSrc = here("vendor/pdf-worker.js");
  let doc;
  try { doc = await pdfjs.getDocument({ data: await file.arrayBuffer(), wasmUrl: here("vendor/wasm/"), isEvalSupported: false }).promise; }
  catch (e) { throw new BadFile(e.name === "PasswordException" ? "This PDF is locked with a password. Remove the password and try again." : "This PDF is damaged and could not be opened."); }
  if (doc.numPages > MAX_PAGES) throw new BadFile(`This PDF has ${doc.numPages} pages. The website handles up to ${MAX_PAGES}.`);
  const out = { kind: "pdf", pages: [], sizes: [], metadata: [], notices: [], qrs: [], layers: [], ext: ".pdf" };
  const { info, metadata } = await doc.getMetadata().catch(() => ({ info: {} }));
  for (const [key, label, sensitive] of [["Author", "Author", true], ["Title", "Title"], ["Subject", "Subject"], ["Keywords", "Keywords"], ["Creator", "Made with"], ["Producer", "PDF software"], ["CreationDate", "Created on"], ["ModDate", "Edited on"]])
    if (info?.[key]) out.metadata.push(item(label, String(info[key]).replace(/^D:(\d{4})(\d\d)(\d\d).*/, "$1-$2-$3"), !!sensitive, key === "Author" ? "person" : "info"));
  if (metadata) out.metadata.push(item("Editing history (XMP)", "Present"));
  for (const name of Object.keys((await doc.getAttachments().catch(() => null)) || {})) out.metadata.push(item("Attached file", name, true));
  const ruler = pen(canvas(1, 1));
  for (let n = 0; n < doc.numPages; n++) {
    say(doc.numPages > 1 ? `Reading page ${n + 1} of ${doc.numPages}` : "Reading the page");
    const page = await doc.getPage(n + 1), base = page.getViewport({ scale: 1 }), scale = Math.min(3, 1900 / Math.max(base.width, base.height)), view = page.getViewport({ scale });
    const c = canvas(view.width, view.height);
    await page.render({ canvasContext: pen(c), canvas: c, viewport: view, background: "#fff" }).promise;
    out.pages.push(c); out.sizes.push([base.width, base.height]);
    const content = await page.getTextContent(), words = [];
    for (const t of content.items) {
      if (!t.str?.trim()) continue;
      const [a, b, , , e, f] = pdfjs.Util.transform(view.transform, t.transform), size = Math.hypot(a, b), len = t.width * scale;
      if (Math.abs(b) > size * 0.1) { // sideways text: hide the whole run
        const up = Math.sign(b) * len;
        words.push({ text: t.str.trim(), box: [e - size, Math.min(f, f + up), e + size * 0.3, Math.max(f, f + up)], cuts: [0, ...Array(t.str.trim().length).fill(1)] });
        continue;
      }
      ruler.font = `100px "${t.fontName}", ${content.styles[t.fontName]?.fontFamily || "sans-serif"}`;
      const full = ruler.measureText(t.str).width || 1, at = (i) => ruler.measureText(t.str.slice(0, i)).width / full;
      for (const m of t.str.matchAll(/\S+/g)) {
        const x0 = at(m.index), x1 = at(m.index + m[0].length);
        words.push({ text: m[0], box: [e + x0 * len, f - size * 0.85, e + x1 * len, f + size * 0.25], cuts: Array.from({ length: m[0].length + 1 }, (_, i) => (at(m.index + i) - x0) / (x1 - x0 || 1)) });
      }
    }
    if (words.length) out.layers.push(layer(n, "text", words));
    out.qrs.push(...(await readQrs(c)).map((q) => ({ ...q, page: n })));
    // Pictures, form fields and comments are not in the text layer, so the drawn page is read as well.
    out.layers.push(...(await readWords(c)).map((w) => layer(n, "ocr", w)));
  }
  doc.loadingTask.destroy();
  return out;
}

async function openText(file) {
  const text = (await file.text()).replace(/\r\n/g, "\n");
  if (/\0/.test(text)) throw new BadFile("This does not look like a text file.");
  return { kind: "text", pages: [], metadata: [], notices: [], qrs: [], layers: [{ page: 0, source: "text", text, where: null }], ext: ".txt" };
}

async function open(file, say) {
  if (!file.size) throw new BadFile("This file is empty.");
  const head = new TextDecoder("latin1").decode(await file.slice(0, 1024).arrayBuffer()), name = file.name?.toLowerCase() || "";
  if (head.includes("%PDF-")) return openPdf(file, say);
  if (/ftyp(heic|heix|mif1)/.test(head.slice(0, 16))) throw new BadFile("HEIC photos are not supported yet. Export the photo as JPG and try again.");
  if (/\.docx?$/.test(name)) throw new BadFile("The website cannot open Word files yet. Save the document as a PDF and check that.");
  if (/\.(txt|csv|md|log|json)$/.test(name)) return openText(file);
  if (file.type.startsWith("image/") || head.startsWith("\xff\xd8\xff") || head.startsWith("\x89PNG")) return openImage(file, say);
  throw new BadFile("LeakLens opens images, PDFs and text files.");
}

// ------------------------------------------------------------ scan and redact
const scoreOf = (findings, metadata) => risk([...findings.map((f) => f.type), ...metadata.filter((m) => m.kind === "gps").map(() => "gps")]);

export async function scan(file, say = () => {}) {
  const doc = await open(file, say), findings = [];
  say("Checking what was found");
  const add = (type, value, shown, reason, source, page, boxes, span) => findings.push({ id: findings.length, type, value, masked: shown, reason, source, page, boxes, span,
    label: TYPES[type][0], severity: TYPES[type][1], selected: TYPES[type][1] !== "low" });
  for (const q of doc.qrs) {
    const [type, why] = classifyQr(q.data);
    add(type, q.data, type === "qr_link" ? q.data.slice(0, 60) : "", why, "qr", q.page, [q.box]);
  }
  const lists = doc.layers.map((l) => detect(l.text));
  addRepeats(doc.layers.map((l) => l.text), lists, doc.metadata.filter((m) => m.kind === "person").map((m) => m.value));
  doc.layers.forEach((l, i) => {
    const others = findings.filter((f) => f.page === l.page).flatMap((f) => f.boxes);
    for (const h of lists[i]) {
      const boxes = l.where ? boxesOf(l, h.start, h.end) : [];
      if (l.source === "ocr" && boxes.every((b) => others.some((o) => overlap(b, o)))) continue; // the same item, read again
      add(h.type, h.value, mask(h.value, h.type), h.reason, l.source, l.page, boxes, [h.start, h.end]);
    }
  });
  return { doc, findings, metadata: doc.metadata, notices: doc.notices, risk: scoreOf(findings, doc.metadata) };
}

export async function makeSafe(result, chosen, drawn, say = () => {}) {
  const { doc } = result, picked = result.findings.filter((f) => chosen.has(f.id)), left = result.findings.filter((f) => !chosen.has(f.id));
  const bars = [...picked.flatMap((f) => f.boxes.map((box) => ({ page: f.page, box }))), ...drawn.map((d) => {
    const c = doc.pages[d.page];
    return { page: d.page, box: [d.x * c.width, d.y * c.height, (d.x + d.w) * c.width, (d.y + d.h) * c.height] };
  })];
  say("Blacking out what you chose");
  let blob;
  if (doc.kind === "text") {
    let t = doc.layers[0].text;
    for (const f of [...picked].sort((a, b) => b.span[0] - a.span[0])) t = t.slice(0, f.span[0]) + BAR + t.slice(f.span[1]);
    blob = new Blob([t], { type: "text/plain" });
  } else {
    // New pixels only: metadata, hidden layers and PDF text never reach the copy.
    const pages = doc.pages.map((src, n) => {
      const c = canvas(src.width, src.height), p = pen(c);
      p.drawImage(src, 0, 0);
      p.fillStyle = "#000";
      for (const { page, box: [x0, y0, x1, y1] } of bars) if (page === n) { const m = Math.min(8, Math.max(2, (y1 - y0) * 0.12)); p.fillRect(Math.floor(x0 - m), Math.floor(y0 - m), Math.ceil(x1 - x0 + 2 * m) + 1, Math.ceil(y1 - y0 + 2 * m) + 1); }
      return c;
    });
    if (doc.kind === "image") blob = await toBlob(pages[0], doc.ext === ".jpg" ? "image/jpeg" : "image/png", 0.93);
    else {
      await script("vendor/pdf-lib.js");
      const pdf = await PDFLib.PDFDocument.create({ updateMetadata: false });
      for (const [n, c] of pages.entries()) {
        const img = await pdf.embedJpg(await (await toBlob(c, "image/jpeg", 0.9)).arrayBuffer()), [w, h] = doc.sizes[n];
        pdf.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
      }
      blob = new Blob([await pdf.save()], { type: "application/pdf" });
    }
  }
  say("Opening the safe copy and scanning it again");
  const again = await scan(new File([blob], "copy" + doc.ext, { type: blob.type }));
  const allowed = new Set(left.map((f) => normal(f.value))), hidden = new Set(picked.map((f) => normal(f.value)));
  // OCR sometimes reads a black bar as letters. A real leftover would match a hidden value.
  again.findings = again.findings.filter((f) => !(f.source === "ocr" && !hidden.has(normal(f.value)) && f.boxes.some((o) => bars.some((b) => b.page === f.page && overlap(b.box, o)))));
  again.risk = scoreOf(again.findings, again.metadata);
  const texts = [...again.doc.layers.map((l) => l.text), ...again.doc.qrs.map((q) => q.data)];
  const leaks = [...new Set(picked.filter((f) => normal(f.value).length >= 3 && !allowed.has(normal(f.value)) && texts.some((t) => t === f.value || finder(f.value).test(t))).map((f) => f.label))];
  const fresh = again.findings.filter((f) => !allowed.has(normal(f.value)) && !hidden.has(normal(f.value)) && f.severity !== "low");
  const metaLeft = again.metadata.filter((m) => m.sensitive);
  const count = (l) => l.reduce((o, f) => ({ ...o, [f.label]: (o[f.label] || 0) + 1 }), {});
  return { blob, scan: again, risk: again.risk, leaks, fresh, drawn: drawn.length, removed: count(picked), kept: count(left),
    status: leaks.length || metaLeft.length ? "failed" : fresh.length ? "partial" : "passed" };
}
