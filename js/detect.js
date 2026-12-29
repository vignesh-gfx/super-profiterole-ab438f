// Finds sensitive values in text: patterns, checksums and labels. Same rules as app/detectors.py.
export const TYPES = { // label, severity, risk weight 0..1
  aadhaar: ["Aadhaar number", "high", 0.5], card: ["Card number", "high", 0.5], password: ["Password or PIN", "high", 0.45],
  secret: ["API key or token", "high", 0.45], qr_id: ["Aadhaar QR code", "high", 0.45], account: ["Bank account number", "high", 0.4],
  pan: ["PAN", "high", 0.35], passport: ["Passport number", "high", 0.35], gps: ["GPS location", "high", 0.35], qr_wifi: ["Wi-Fi password QR", "high", 0.35],
  qr_link: ["Suspicious QR link", "high", 0.3], qr_pay: ["Payment QR code", "medium", 0.25], qr_data: ["QR with personal data", "medium", 0.25],
  phone: ["Phone number", "medium", 0.2], upi: ["UPI ID", "medium", 0.2], dob: ["Date of birth", "medium", 0.15], email: ["Email address", "medium", 0.12],
  person: ["Person name", "medium", 0.1], ifsc: ["IFSC code", "low", 0.08], qr: ["QR code", "low", 0.05], location: ["Place", "low", 0.05],
};

const D = ["0123456789", "1234067895", "2340178956", "3401289567", "4012395678", "5987604321", "6598710432", "7659821043", "8765932104", "9876543210"];
const P = ["0123456789", "1576283094", "5803796142", "8916043527", "9453126870", "4286573901", "2793806415", "7046913258"];
export const verhoeff = (n) => [...n].reverse().reduce((c, ch, i) => +D[c][+P[i % 8][+ch]], 0) === 0;
export const luhn = (n) => [...n].reverse().reduce((s, ch, i) => s + (i % 2 ? (+ch > 4 ? ch * 2 - 9 : ch * 2) : +ch), 0) % 10 === 0;
const digits = (s) => s.replace(/\D/g, "");

const PLACES = ("Kerala|Tamil Nadu|Karnataka|Maharashtra|Gujarat|Rajasthan|Punjab|Haryana|Uttar Pradesh|Madhya Pradesh|Andhra Pradesh|Telangana|Odisha|West Bengal|Bihar|Assam|Goa|" +
  "Kochi|Ernakulam|Thiruvananthapuram|Trivandrum|Kozhikode|Calicut|Thrissur|Kollam|Kannur|Kottayam|Alappuzha|Palakkad|Malappuram|Kasaragod|Pathanamthitta|Idukki|Wayanad|Angamaly|Aluva|" +
  "Bengaluru|Bangalore|Mysuru|Mangaluru|Chennai|Coimbatore|Madurai|Hyderabad|Mumbai|Pune|Nagpur|Delhi|New Delhi|Noida|Gurugram|Kolkata|Ahmedabad|Surat|Jaipur|Lucknow|Kanpur|Bhopal|Indore|Patna|Chandigarh|Visakhapatnam|Vijayawada|Bhubaneswar|Guwahati");

// [type, pattern (value is group "v" or the whole match), reason, extra test]
const NOT_PASSWORD = new Set(["required", "enter", "forgot", "reset", "change", "incorrect", "invalid", "your", "the", "protected", "code"]);
const RULES = [
  ["secret", /\b(?:AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|AIza[\w-]{35}|xox[abp]-[A-Za-z0-9-]{10,}|sk[-_][\w-]{20,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,})/dg, "Matches a known key format"],
  ["password", /\b(?:pass\s?word|passwd|pwd|passcode|pass\s?phrase|m?pin|otp|cvv2?|cvc)\b(?:(?<gap>\s*[:=\t]\s*)|\s+(?<is>is)\s+:?\s*)(?<v>\S{3,})/dgi, "Follows a password or PIN label", (m) => {
    const { v, is, gap } = m.groups;
    if ((is || gap?.includes("\n")) && !/\d|[^\w\s.,:]/.test(v)) return false;
    return !NOT_PASSWORD.has(v.toLowerCase().replace(/[.,:]+$/, "")) && (v.match(/[A-Za-z0-9]/g) || []).length > 1;
  }],
  ["password", /\b(?<v>\d{4,8})\b(?=\s+is\s+(?:your|the)\b[^]{0,40}?(?:\bOTP\b|one[- ]time|code))/dgi, "One-time code"],
  ["password", /\bOTP\b[^\d\n]{0,15}(?<v>\d{4,8})(?!\d)/dgi, "One-time code"],
  ["account", /(?:\ba\/?c\b|\bacct\b|\baccount\b)(?:\s*(?:no|number|num|#))?\s*\.?\s*[:\-#]?\s*(?<v>\d{9,18})(?!\d)/dgi, "Follows an account label"],
  ["card", /(?<!\d)[3-68](?:[ -]?\d){12,18}(?!\d)/dg, "Card checksum is valid", (m) => luhn(digits(m[0])) && new Set(digits(m[0])).size > 1],
  ["aadhaar", /(?<!\d)(?<!\d{4}[ -])[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?!\d)(?![ -]\d{4}(?!\d))/dg, "Aadhaar checksum is valid", (m, text) => {
    if (verhoeff(digits(m[0]))) return true;
    return /aadhaa?r|uidai|\buid\b/i.test(text.slice(Math.max(0, m.index - 60), m.index + 74)) && "Checksum fails, but it is next to the word Aadhaar";
  }],
  ["pan", /\b[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]\b/dg, "Matches the PAN format"],
  ["passport", /passport\D{0,20}?\b(?<v>[A-Z][1-9]\d{6})\b/dgi, "Follows a passport label"],
  ["email", /[\w.%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/dg, "Matches the email format"],
  ["upi", /\b[\w.-]{2,}@(?:ok(?:axis|icici|sbi|hdfcbank)|upi|ybl|ibl|axl|paytm|pt(?:axis|yes|sbi|hdfc)|apl|yapl|sbi|icici|hdfcbank|axisbank|kotak|barodampay|cnrb|fbl|federal|ikwik|freecharge|jupiteraxis|slc|superyes)\b(?!\.\w)/dgi, "Uses a known UPI handle"],
  ["dob", /(?:\bD\.?O\.?B\b|date of birth|\bborn(?: on)?)\.?\s*[:\-]?\s*(?<v>\d{1,2}[/.\- ](?:\d{1,2}|[A-Za-z]{3,9})[/.\- ]\d{2,4})/dgi, "Follows a date of birth label"],
  ["gps", /(?<![\d.])-?\d{1,2}\.\d{4,}\s*,\s*-?\d{1,3}\.\d{4,}(?!\d)/dg, "Looks like map coordinates"],
  ["phone", /(?<![\d.])(?:\+?91[ -]?|0)?(?:[6-9]\d{4}[ -]?\d{5}|[6-9]\d{2}[ -]\d{3}[ -]\d{4})(?!\d)/dg, "Matches an Indian mobile number"],
  ["phone", /(?:phone|tel|ph|landline)\w*\s*\.?\s*[:\-]?\s*(?<v>0\d{2,4}[ -]?\d{6,8})(?!\d)/dgi, "Follows a phone label"],
  ["ifsc", /\b[A-Z]{4}0[A-Z0-9]{6}\b/dg, "Matches the IFSC format"],
  ["location", /\bpin\s?code\s*[:\-]?\s*(?<v>\d{3} ?\d{3})(?!\d)/dgi, "Follows a PIN code label"],
  ["person", /(?<before>\w+[ \t]+)?\b(?:Name|S\/O|D\/O|W\/O|C\/O|Holder) *[:\t][ \t]*(?<v>[A-Z][A-Za-z.']*(?: [A-Z][A-Za-z.']*){0,3})/dg, "Follows a name label",
    (m) => !/^(file|bank|branch|user|company|project|domain|host|product|city)\s*$/i.test(m.groups.before || "")],
  ["location", new RegExp(`\\b(?:${PLACES})\\b`, "dg"), "Known Indian place name"],
];

export function detect(text) {
  const hits = [];
  for (const [type, rx, reason, test] of RULES) for (const m of text.matchAll(rx)) {
    const ok = test ? test(m, text) : true;
    if (!ok) continue;
    let [start, end] = m.indices.groups?.v ?? m.indices[0];
    if (m.groups?.is) end = start + text.slice(start, end).replace(/[.,;]+$/, "").length;
    if (!hits.some((h) => h.start < end && start < h.end)) hits.push({ type, start, end, value: text.slice(start, end), reason: typeof ok === "string" ? ok : reason });
  }
  return hits;
}

export const normal = (v) => v.replace(/[\s-]+/g, "").toLowerCase();
export const finder = (v) => new RegExp("(?<!\\w)" + [...v.replace(/[\s-]+/g, "")].map((c) => c.replace(/[^\w\s]/g, "\\$&")).join("[\\s-]*") + "(?!\\w)", "gi");

// If a value is caught once, catch every other copy in the file too.
export function addRepeats(texts, lists, names = []) {
  const known = new Map(names.filter((n) => /^[A-Z][\w.]+( [A-Z][\w.]*)+$/.test(n)).map((n) => [normal(n), { type: "person", value: n }]));
  for (const h of lists.flat()) if (normal(h.value).length >= 4 && !known.has(normal(h.value))) known.set(normal(h.value), h);
  texts.forEach((text, i) => {
    for (const h of known.values()) for (const m of text.matchAll(finder(h.value))) {
      const start = m.index, end = start + m[0].length;
      if (!lists[i].some((o) => o.start < end && start < o.end)) lists[i].push({ type: h.type, start, end, value: m[0], reason: "Repeats a value found elsewhere in the file" });
    }
    lists[i].sort((a, b) => a.start - b.start);
  });
}

export function mask(value, type) {
  const v = value.replace(/\s+/g, " ");
  if (type === "password" || type === "secret") return "•".repeat(8);
  if (type === "email" || type === "upi") return v[0] + "•".repeat(5) + v.slice(v.indexOf("@"));
  if (digits(v).length >= 9) return [...v].map((c, i) => (i >= v.length - 4 || " -+".includes(c) ? c : "•")).join("");
  return v[0] + "•".repeat(Math.max(3, v.length - 1));
}

// 0 to 100. Each kind of data closes part of the remaining gap, so one Aadhaar number
// outweighs many place names. The parts always add up to the score.
export function risk(types) {
  const counts = {};
  for (const t of types) counts[t] = (counts[t] || 0) + 1;
  const list = Object.entries(counts).map(([t, n]) => ({ t, n, w: Math.min(0.75, TYPES[t][2] * (1 + 0.15 * (n - 1))) })).sort((a, b) => b.w - a.w);
  let left = 1, score = 0;
  const parts = list.map(({ t, n, w }) => {
    left *= 1 - w;
    const total = Math.round((1 - left) * 100), points = total - score;
    score = total;
    return { label: TYPES[t][0], severity: TYPES[t][1], count: n, points };
  });
  return { score, parts, band: !parts.length ? "None" : score < 25 ? "Low" : score < 50 ? "Medium" : score < 75 ? "High" : "Critical" };
}

// ---------------------------------------------------------------- QR contents
export function linkWarnings(url) {
  let u;
  try { u = new URL(url); } catch { return ["not a valid address"]; }
  const h = u.hostname.toLowerCase(), out = [];
  if (u.protocol === "http:") out.push("not encrypted (http)");
  if (/^[\d.]+$/.test(h) || h.includes(":")) out.push("uses a raw IP address");
  if (/^(www\.)?(bit\.ly|tinyurl\.com|t\.co|goo\.gl|is\.gd|cutt\.ly|rb\.gy|ow\.ly|shorturl\.at|tiny\.cc)$/.test(h)) out.push("shortened, so the real destination is hidden");
  if (h.includes("xn--")) out.push("uses look-alike characters");
  if (u.username) out.push("hides the real site after an @ sign");
  if (/\.(zip|xyz|top|click|tk|ml|cf|gq|icu|buzz|rest|cam)$/.test(h)) out.push("uses a domain ending often seen in scams");
  if (h.split(".").length > 4) out.push("has an unusual number of subdomains");
  if (/kyc|verify|login|reward|refund|lottery|prize|update|unlock|secure/.test(h)) out.push("has bait words in the site name");
  return out;
}
export function classifyQr(data) {
  const low = data.toLowerCase();
  if (low.startsWith("upi:")) return ["qr_pay", "Shows who gets paid"];
  if (low.startsWith("wifi:")) return ["qr_wifi", "Contains a network name and password"];
  if (low.includes("printletterbarcodedata") || (/^\d+$/.test(data) && data.length > 500)) return ["qr_id", "Holds name, address and date of birth"];
  if (/^(begin:vcard|mecard:|tel:|mailto:|smsto:|geo:)/.test(low)) return ["qr_data", "Contains contact or location details"];
  if (/^https?:/.test(low)) { const why = linkWarnings(data); if (why.length) return ["qr_link", "Link " + why.join("; ")]; }
  const kinds = [...new Set(detect(data).filter((h) => !["person", "location"].includes(h.type)).map((h) => TYPES[h.type][0]))];
  if (kinds.length) return ["qr_data", "Contains: " + kinds.join(", ")];
  return ["qr", /^https?:/.test(low) ? "Link with no warning signs" : data ? "Contains plain text" : "Could not be decoded. Check it yourself."];
}
