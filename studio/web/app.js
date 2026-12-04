"use strict";
// Garmin Face Studio editor. The preview follows the same rules as studio/generator.py,
// so what you see here is what the watch draws.

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "style") e.style.cssText = v;
    else if (k === "value") e.value = v;
    else if (k === "checked") e.checked = !!v;
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const pad = (n) => String(n).padStart(2, "0");
const nowS = () => Math.floor(Date.now() / 1000);
function log(msg, cls) {
  const l = $("#log");
  l.append(h("span", { class: cls || "" }, `[${new Date().toLocaleTimeString()}] ${msg}\n`));
  l.scrollTop = l.scrollHeight;
  $("#lastLog").textContent = String(msg).split("\n").pop();
}
function toast(msg, cls = "", ms = 4500) {
  const t = h("div", { class: "toast " + cls }, msg);
  $("#toasts").append(t);
  setTimeout(() => t.remove(), ms);
  log(msg, cls);
}
async function busy(btn, fn) { btn.classList.add("busy"); try { return await fn(); } finally { btn.classList.remove("busy"); } }
async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.json();
}

// ---------- device model (Venu Sq 2, measured in the simulator) ----------
const FONTS = {
  xtiny: { h: 39, asc: 31, fam: "Roboto Condensed", ref: "HAMBURGEFONSTIV", w: 263, label: "XTINY (39)" },
  tiny: { h: 44, asc: 35, fam: "Roboto Condensed", ref: "HAMBURGEFONSTIV", w: 296, label: "TINY (44)" },
  small: { h: 51, asc: 40, fam: "Roboto Condensed", ref: "HAMBURGEFONSTIV", w: 347, label: "SMALL (51)" },
  medium: { h: 59, asc: 47, fam: "Roboto Condensed", ref: "HAMBURGEFONSTIV", w: 395, label: "MEDIUM (59)" },
  large: { h: 68, asc: 54, fam: "Roboto Condensed", ref: "HAMBURGEFONSTIV", w: 461, label: "LARGE (68)" },
  numMild: { h: 82, asc: 60, fam: "Yantramanav", ref: "0", w: 32, num: true, label: "NUMERI MILD (82)" },
  numMedium: { h: 105, asc: 76, fam: "Yantramanav", ref: "0", w: 41, num: true, label: "NUMERI MEDIUM (105)" },
  numHot: { h: 155, asc: 112, fam: "Yantramanav", ref: "0", w: 60, num: true, label: "NUMERI HOT (155)" },
  numThaiHot: { h: 181, asc: 131, fam: "Yantramanav", ref: "0", w: 70, num: true, label: "NUMERI THAI HOT (181)" },
};
const MEM_LIMIT = 131072; // watch-face memory on Venu Sq 2
const CORNER = 34;         // approximate screen corner radius
function calibrateFonts() {
  const c = document.createElement("canvas").getContext("2d");
  for (const f of Object.values(FONTS)) {
    c.font = `100px "${f.fam}"`;
    f.px = 100 * f.w / c.measureText(f.ref).width;
  }
}
const DIGITS = [0x0E,0x11,0x13,0x15,0x19,0x11,0x0E, 0x04,0x0C,0x04,0x04,0x04,0x04,0x0E, 0x0E,0x11,0x01,0x02,0x04,0x08,0x1F,
  0x1F,0x02,0x04,0x02,0x01,0x11,0x0E, 0x02,0x06,0x0A,0x12,0x1F,0x02,0x02, 0x1F,0x10,0x1E,0x01,0x01,0x11,0x0E,
  0x06,0x08,0x10,0x1E,0x11,0x11,0x0E, 0x1F,0x01,0x02,0x04,0x08,0x08,0x08, 0x0E,0x11,0x11,0x0E,0x11,0x11,0x0E,
  0x0E,0x11,0x11,0x0F,0x01,0x02,0x0C];

const BUILTIN_VARS = [
  ["Tempo", "time.hour", "Ora (0-23)", 14, 0, 23], ["Tempo", "time.min", "Minuti", 35, 0, 59], ["Tempo", "time.sec", "Secondi", 0, 0, 59],
  ["Tempo", "date.dow", "Giorno settimana", "Dom"], ["Tempo", "date.day", "Giorno", 15, 1, 31], ["Tempo", "date.month", "Mese", "Nov"], ["Tempo", "date.year", "Anno", 2026],
  ["Attività", "act.steps", "Passi", 6432, 0, 30000], ["Attività", "act.stepGoal", "Obiettivo passi", 10000, 1000, 30000],
  ["Attività", "act.calories", "Calorie", 1250, 0, 5000], ["Attività", "act.moveBar", "Sedentarietà 0-5", 0, 0, 5], ["Attività", "act.floors", "Piani", 5, 0, 50],
  ["Salute", "hr", "Battito", 72, 30, 200], ["Salute", "bodyBattery", "Body Battery", 64, 0, 100], ["Salute", "stress", "Stress", 28, 0, 100],
  ["Dispositivo", "battery", "Batteria %", 78, 0, 100], ["Dispositivo", "notifications", "Notifiche", 2, 0, 20], ["Dispositivo", "phone", "Telefono connesso", 1, 0, 1],
];
const AUTO_VARS = { now: "Ora Unix (automatica)", awake: "Sveglio 1 / AOD 0 (automatica)" };
const FILTERS = [["", "valore"], ["02", "2 cifre (07)"], ["0", "0 decimali"], ["1", "1 decimale"], ["2", "2 decimali"], ["upper", "MAIUSCOLO"],
  ["countdown", "conto alla rovescia (unix)"], ["ago", "tempo trascorso (unix)"], ["time", "ora HH:MM (unix)"], ["day", "giorno sett. (unix)"]];
const OPS = [["==", "="], ["!=", "≠"], [">", ">"], [">=", "≥"], ["<", "<"], ["<=", "≤"], ["within", "entro N s"], ["missing", "assente"], ["present", "presente"]];
const DAYS = ["Dom", "Lun", "Mar", "Mer", "Gio", "Ven", "Sab"];

const TYPES = {
  text: { icon: "T", label: "Testo / dato", make: () => ({ x: 60, y: 160, w: 200, h: 39, text: "Testo {time.hour|02}:{time.min|02}", font: "xtiny", color: "#FFFFFF", justify: "center" }) },
  pixeltime: { icon: "⌚", label: "Ora pixel", make: () => ({ x: 60, y: 50, w: 200, h: 56, scale: 8, color: "#3CFF6E", glow: "#0A4A22", colonBlink: true }) },
  bar: { icon: "▬", label: "Barra", make: () => ({ x: 40, y: 220, w: 240, h: 8, var: "battery", max: 100, segments: 0, color: "#D97757", bg: "#2A2A2A", warnAt: "", warnColor: "#E5484D", radius: 4 }) },
  rect: { icon: "▭", label: "Rettangolo", make: () => ({ x: 60, y: 60, w: 100, h: 60, color: "#333333", fill: true, radius: 8, pen: 2 }) },
  panel: { icon: "▣", label: "Pannello", make: () => ({ x: 20, y: 130, w: 280, h: 110, color: "#3CFF6E", title: "PANNELLO", titleColor: "#000000", font: "xtiny", radius: 0, pen: 2 }) },
  sprite: { icon: "☺", label: "Animazione", make: () => ({ x: 22, y: 60, w: 220, h: 148, anims: Object.keys(P.sprites).slice(0, 1), scale: 4 }) },
  scanlines: { icon: "≡", label: "Linee CRT", make: () => ({ x: 0, y: 0, w: 320, h: 360, step: 3, color: "#000000" }) },
};

// ---------- state ----------
let P = null, fileName = null, sel = null, zoom = 1.5, lastPrg = null, lastSize = 0, dirty = false;
const undo = [], redo = [];
const sim = { vars: {}, force: "", aod: false, play: true, wake: 0, t0: performance.now(), h24: true, realTime: false };
let tab = "props";

function varCatalog() {
  const out = BUILTIN_VARS.map(([g, n, l]) => ({ g, n, l }));
  for (const s of P.sources || []) {
    for (const f of s.fields || []) out.push({ g: "Web: " + s.id, n: `web.${s.id}.${f.name}`, l: f.name });
    out.push({ g: "Web: " + s.id, n: `web.${s.id}._at`, l: "ultimo aggiornamento (unix)" });
  }
  out.push({ g: "Automatiche", n: "now", l: AUTO_VARS.now }, { g: "Automatiche", n: "awake", l: AUTO_VARS.awake });
  return out;
}
function ensureSimVars() {
  for (const [, n, , d] of BUILTIN_VARS) if (!(n in sim.vars)) sim.vars[n] = d;
  for (const s of P.sources || []) {
    // sample "now+7800" = 7800 s from now, so example timestamps stay in the future
    for (const f of s.fields || []) if (!(`web.${s.id}.${f.name}` in sim.vars))
      sim.vars[`web.${s.id}.${f.name}`] = typeof f.sample === "string" && f.sample.startsWith("now") ? nowS() + Number(f.sample.slice(3) || 0) : f.sample ?? "";
    if (!(`web.${s.id}._at` in sim.vars)) sim.vars[`web.${s.id}._at`] = nowS() - 300;
  }
}
function V(name) {
  if (name === "now") return nowS();
  if (name === "awake") return sim.aod ? 0 : 1;
  const v = sim.vars[name];
  return v === "" || v === undefined ? null : v;
}
const isVarName = (v) => typeof v === "string" && num(v) == null && varCatalog().some((x) => x.n === v);
function num(v) { if (v === null || v === undefined || v === "") return null; const n = Number(v); return isNaN(n) ? null : n; }

// ---------- the rules (mirror of generator.py) ----------
function condOK(c) {
  const v = V(c.var), op = c.op || "==";
  if (op === "missing") return v == null;
  if (op === "present") return v != null;
  if (isVarName(c.value) && op !== "within") { const a = num(v), b = num(V(c.value)); return a != null && b != null && { "==": a === b, "!=": a !== b, ">": a > b, ">=": a >= b, "<": a < b, "<=": a <= b }[op]; }
  const n = num(c.value);
  if (op === "within") { const x = num(v); return x != null && nowS() - x <= (n || 0); }
  if (n === null) { const eq = v != null && String(v) === String(c.value); return op === "==" ? eq : op === "!=" ? !eq : false; }
  const x = num(v);
  if (x == null) return false;
  return { "==": x === n, "!=": x !== n, ">": x > n, ">=": x >= n, "<": x < n, "<=": x <= n }[op];
}
function activeScenario() {
  if (sim.force) return sim.force;
  for (const s of P.scenarios) if (s.when.length && (s.mode === "any" ? s.when.some(condOK) : s.when.every(condOK))) return s.id;
  const d = P.scenarios.find((s) => !s.when.length);
  return d ? d.id : null;
}
function dur(s) { s = Math.max(0, s); const m = Math.floor(s / 60); return m >= 60 ? Math.floor(m / 60) + "h" + pad(m % 60) : m + "m"; }
function fmt(v, f) {
  if (v == null) return "--";
  if (f === "upper") return String(v).toUpperCase();
  const n = num(v);
  if (n == null) return String(v);
  switch (f) {
    case "": return Number.isInteger(n) ? String(n) : n.toFixed(0);
    case "02": return String(Math.trunc(n)).padStart(2, "0");
    case "0": return n.toFixed(0);
    case "1": return n.toFixed(1);
    case "2": return n.toFixed(2);
    case "countdown": return dur(n - nowS());
    case "ago": return dur(nowS() - n);
    case "time": { const d = new Date(n * 1000); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
    case "day": return DAYS[new Date(n * 1000).getDay()];
  }
  return String(v);
}
const VAR_RE = /\{([A-Za-z0-9_.]+)(?:\|([A-Za-z0-9]+))?\}/g;
const tpl = (t) => String(t || "").replace(VAR_RE, (_, n, f) => fmt(V(n), f || ""));

function animLen() {
  const used = new Set(P.elements.filter((e) => e.type === "sprite").flatMap((e) => e.anims || []));
  const lens = [...used].filter((a) => P.sprites[a]).map((a) => spriteSeq(P.sprites[a]).length);
  return lens.length ? Math.max(...lens) : Math.max(1, Math.floor(3000 / (P.tickMs || 90)));
}
function tickNow() {
  if (sim.aod) return 0;
  if (sim.frozen != null) return sim.frozen;
  const t = Math.floor((performance.now() - sim.t0) / (P.tickMs || 90));
  return P.animOnce ? Math.min(t, animLen()) : t;
}
function restartAnim() { sim.wake++; sim.t0 = performance.now(); sim.frozen = null; }
// like the watch: coming back to the face always restarts; a wrist raise only in "every glance" mode
function glance() {
  if (P.animTrigger === "show") { sim.frozen = tickNow(); toast("Sguardo: con “solo al ritorno sul quadrante” l'animazione resta ferma.", "warn"); }
  else restartAnim();
}
function isVisible(e, sc, tick) {
  if (e.hidden) return false;
  if (e.scenarios && e.scenarios.length && !e.scenarios.includes(sc)) return false;
  const show = e.show || "awake";
  if (show === "awake" && sim.aod) return false;
  if (show === "aod" && !sim.aod) return false;
  if (+e.blinkMs > 0 && Math.floor(tick * (P.tickMs || 90) / e.blinkMs) % 2 !== 0) return false;
  return true;
}
function spriteSeq(s) {
  const tick = Math.max(20, P.tickMs || 90), out = [];
  s.seq.forEach((i, k) => { const n = Math.max(1, Math.round((s.durs ? s.durs[k] : tick) / tick)); for (let j = 0; j < n; j++) out.push(i); });
  return out;
}
function drawSprite(ctx, s, frame, ox, oy, sc) {
  const d = s.frames[frame];
  for (let i = 0; i < d.length; i += 3) {
    const v = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    ctx.fillStyle = s.palette[v & 3];
    ctx.fillRect(ox + (v >> 14) * sc, oy + ((v >> 8) & 63) * sc, ((v >> 2) & 63) * sc, sc);
  }
}
function pixelTime(ctx, s, x, y, color, colon) {
  let hh = num(V("time.hour")) || 0; const mm = num(V("time.min")) || 0;
  if (!sim.h24) hh = hh % 12 === 0 ? 12 : hh % 12;
  const ds = [Math.floor(hh / 10), hh % 10, Math.floor(mm / 10), mm % 10];
  ctx.fillStyle = color;
  let cx = x;
  for (let i = 0; i < 4; i++) {
    for (let r = 0; r < 7; r++) {
      const bits = DIGITS[ds[i] * 7 + r];
      for (let c = 0; c < 5; c++) if (bits & (0x10 >> c)) ctx.fillRect(cx + c * s, y + r * s, s, s);
    }
    cx += 6 * s;
    if (i === 1) { if (colon) { ctx.fillRect(cx, y + 2 * s, s, s); ctx.fillRect(cx, y + 4 * s, s, s); } cx += 2 * s; }
  }
}
function setFont(ctx, key) { const f = FONTS[key] || FONTS.xtiny; ctx.font = `${f.px || f.h * .85}px "${f.fam}"`; return f; }
function roundRect(ctx, x, y, w, hh, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, hh, r) : ctx.rect(x, y, w, hh); }

function render(ctx, opts = {}) {
  const W = P.width, H = P.height, tick = opts.tick ?? tickNow(), sc = opts.scenario ?? activeScenario();
  const mins = num(V("time.min")) || 0;
  const sx = sim.aod && P.aodShift ? (mins % 5 - 2) * 4 : 0, sy = sim.aod && P.aodShift ? (mins % 3 - 1) * 6 : 0;
  const colon = !sim.aod && Math.floor(tick * (P.tickMs || 90) / 500) % 2 === 0 || sim.aod;
  ctx.fillStyle = P.background || "#000";
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
  for (const e of P.elements) {
    if (!isVisible(e, sc, tick)) continue;
    const x = +e.x + sx, y = +e.y + sy, w = +e.w, hh = +e.h;
    switch (e.type) {
      case "text": {
        const f = setFont(ctx, e.font);
        ctx.fillStyle = e.color; ctx.textAlign = e.justify || "left";
        const ax = e.justify === "center" ? x + Math.floor(w / 2) : e.justify === "right" ? x + w : x;
        ctx.fillText(tpl(e.text), ax, y + f.asc);
        break;
      }
      case "pixeltime":
        if (e.glow) pixelTime(ctx, +e.scale, x + Math.max(1, e.scale >> 2), y + Math.max(1, e.scale >> 2), e.glow, !e.colonBlink || colon);
        pixelTime(ctx, +e.scale, x, y, e.color, !e.colonBlink || colon);
        break;
      case "bar": {
        const v = num(V(e.var)), max = (isVarName(e.max) ? num(V(e.max)) : num(e.max)) || 100;
        let pct = v == null ? 0 : Math.min(1, Math.max(0, v / max));
        const warn = num(e.warnAt), c = warn != null && v != null && v >= warn ? e.warnColor : e.color;
        const segs = +e.segments || 0;
        if (segs > 0) {
          const sw = Math.floor((w - (segs - 1) * 3) / segs), lit = Math.floor(pct * segs + .5);
          for (let i = 0; i < segs; i++) { ctx.fillStyle = i < lit ? c : e.bg; ctx.fillRect(x + i * (sw + 3), y, sw, hh); }
        } else {
          const r = +e.radius || 0;
          ctx.fillStyle = e.bg; roundRect(ctx, x, y, w, hh, r); ctx.fill();
          let fw = Math.floor(w * pct);
          if (fw > 0) { fw = Math.max(fw, 2 * r); ctx.fillStyle = c; roundRect(ctx, x, y, fw, hh, r); ctx.fill(); }
        }
        break;
      }
      case "rect": case "panel": {
        const r = +e.radius || 0, pen = Math.max(1, +e.pen || 2);
        if (e.type === "rect" && e.fill !== false) { ctx.fillStyle = e.color; roundRect(ctx, x, y, w, hh, r); ctx.fill(); }
        else { ctx.strokeStyle = e.color; ctx.lineWidth = pen; roundRect(ctx, x, y, w, hh, r); ctx.stroke(); }
        if (e.type === "panel" && e.title) {
          const f = setFont(ctx, e.font), t = tpl(e.title), tw = ctx.measureText(t).width + 12;
          ctx.fillStyle = e.color; ctx.fillRect(x + 10, y - 4, tw, f.h - 8);
          ctx.fillStyle = e.titleColor || "#000"; ctx.textAlign = "left"; ctx.fillText(t, x + 16, y - 12 + f.asc);
        }
        break;
      }
      case "sprite": {
        const anims = (e.anims || []).filter((a) => P.sprites[a]);
        if (!anims.length) { if (!opts.clean) { ctx.strokeStyle = "#888"; ctx.setLineDash([4, 4]); ctx.strokeRect(x, y, w, hh); ctx.setLineDash([]); } break; }
        const s = P.sprites[anims[sim.wake % anims.length]], seq = spriteSeq(s);
        drawSprite(ctx, s, seq[tick % seq.length], x, y, +e.scale || 1);
        break;
      }
      case "scanlines":
        ctx.fillStyle = e.color || "#000";
        for (let yy = y; yy < y + hh; yy += Math.max(2, +e.step || 3)) ctx.fillRect(x, yy, w + 1, 1);
        break;
    }
  }
  return sc;
}

// ---------- canvas, selection, guides ----------
const canvas = $("#screen"), ctx = canvas.getContext("2d");
let drag = null, guides = [];
function resizeCanvas() {
  canvas.width = P.width * zoom; canvas.height = P.height * zoom;
  canvas.style.borderRadius = CORNER * zoom + "px";
  $("#zoomLbl").textContent = Math.round(zoom * 100) + "%";
}
function fitZoom() {
  const st = $("#stage").getBoundingClientRect();
  zoom = Math.max(.5, Math.min(2, Math.floor(Math.min((st.height - 110) / P.height, (st.width - 110) / P.width) * 4) / 4));
  resizeCanvas();
}
function frame() {
  if (!P) return requestAnimationFrame(frame);
  if (sim.realTime) { const d = new Date(); sim.vars["time.hour"] = d.getHours(); sim.vars["time.min"] = d.getMinutes(); sim.vars["time.sec"] = d.getSeconds(); }
  ctx.setTransform(zoom, 0, 0, zoom, 0, 0);
  ctx.imageSmoothingEnabled = false;
  const sc = render(ctx);
  // overlays
  if ($("#gridChk").checked) {
    ctx.fillStyle = "#ffffff14";
    for (let x = 0; x < P.width; x += 20) ctx.fillRect(x, 0, 1 / zoom, P.height);
    for (let y = 0; y < P.height; y += 20) ctx.fillRect(0, y, P.width, 1 / zoom);
  }
  if ($("#safeChk").checked) {
    ctx.strokeStyle = "#ffffff33"; ctx.setLineDash([3, 3]); ctx.lineWidth = 1 / zoom;
    roundRect(ctx, 12, 8, P.width - 24, P.height - 16, CORNER - 6); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.strokeStyle = "#ff3df0"; ctx.lineWidth = 1 / zoom;
  for (const g of guides) { ctx.beginPath(); if (g.x != null) { ctx.moveTo(g.x, 0); ctx.lineTo(g.x, P.height); } else { ctx.moveTo(0, g.y); ctx.lineTo(P.width, g.y); } ctx.stroke(); }
  const e = selEl();
  if (e) {
    ctx.strokeStyle = "#4c9aff"; ctx.lineWidth = 1.5 / zoom; ctx.strokeRect(+e.x, +e.y, +e.w, +e.h);
    ctx.fillStyle = "#4c9aff";
    for (const [hx, hy] of handles(e)) ctx.fillRect(hx - 4 / zoom, hy - 4 / zoom, 8 / zoom, 8 / zoom);
  }
  if (sc !== frame.lastSc) { frame.lastSc = sc; drawScenarioBar(); if (tab === "scen") renderTab(); }
  requestAnimationFrame(frame);
}
const selEl = () => P && P.elements.find((e) => e.id === sel);
function handles(e) {
  const x = +e.x, y = +e.y, w = +e.w, hh = +e.h;
  return [[x, y], [x + w / 2, y], [x + w, y], [x + w, y + hh / 2], [x + w, y + hh], [x + w / 2, y + hh], [x, y + hh], [x, y + hh / 2]];
}
const fixedSize = (e) => e.type === "pixeltime" || e.type === "sprite";
function pt(ev) { const r = canvas.getBoundingClientRect(); return [(ev.clientX - r.left) / zoom, (ev.clientY - r.top) / zoom]; }
canvas.addEventListener("mousedown", (ev) => {
  const [mx, my] = pt(ev), e = selEl();
  if (e && !e.locked && !fixedSize(e)) {
    const hi = handles(e).findIndex(([hx, hy]) => Math.abs(hx - mx) < 7 / zoom && Math.abs(hy - my) < 7 / zoom);
    if (hi >= 0) { snapshot(); drag = { mode: "resize", hi, e, start: { x: +e.x, y: +e.y, w: +e.w, h: +e.h }, mx, my }; return; }
  }
  const sc = activeScenario(), tick = tickNow();
  const hit = [...P.elements].reverse().find((el) => !el.locked && isVisible(el, sc, 0) && mx >= el.x && mx <= +el.x + +el.w && my >= el.y && my <= +el.y + +el.h);
  select(hit ? hit.id : null);
  if (hit) { snapshot(); drag = { mode: "move", e: hit, ox: mx - hit.x, oy: my - hit.y }; }
});
window.addEventListener("mousemove", (ev) => {
  if (!drag) return;
  const [mx, my] = pt(ev), e = drag.e, snap = $("#snapChk").checked;
  guides = [];
  if (drag.mode === "move") {
    let nx = Math.round(mx - drag.ox), ny = Math.round(my - drag.oy);
    if (snap) { [nx, ny] = smartSnap(e, nx, ny); }
    e.x = nx; e.y = ny;
  } else {
    const s = drag.start, dx = Math.round(mx - drag.mx), dy = Math.round(my - drag.my), hi = drag.hi;
    let { x, y, w, h: hh } = s;
    if ([0, 6, 7].includes(hi)) { x = s.x + dx; w = s.w - dx; }
    if ([2, 3, 4].includes(hi)) w = s.w + dx;
    if ([0, 1, 2].includes(hi)) { y = s.y + dy; hh = s.h - dy; }
    if ([4, 5, 6].includes(hi)) hh = s.h + dy;
    if (snap) { x = Math.round(x / 2) * 2; y = Math.round(y / 2) * 2; w = Math.round(w / 2) * 2; hh = Math.round(hh / 2) * 2; }
    Object.assign(e, { x, y, w: Math.max(2, w), h: Math.max(1, hh) });
  }
  changed(false);
});
window.addEventListener("mouseup", () => { if (drag) { drag = null; guides = []; renderTab(); } });
function smartSnap(e, nx, ny) {
  // snap edges/centres to the screen and to other visible elements (QGIS-style smart guides)
  const sc = activeScenario(), xs = [0, P.width / 2, P.width], ys = [0, P.height / 2, P.height];
  for (const o of P.elements) if (o !== e && isVisible(o, sc, 0)) { xs.push(+o.x, +o.x + o.w / 2, +o.x + +o.w); ys.push(+o.y, +o.y + o.h / 2, +o.y + +o.h); }
  const tol = 4;
  for (const [k, off] of [[0, 0], [1, e.w / 2], [2, +e.w]]) { const t = xs.find((g) => Math.abs(nx + off - g) <= tol); if (t != null) { nx = Math.round(t - off); guides.push({ x: t }); break; } }
  for (const [k, off] of [[0, 0], [1, e.h / 2], [2, +e.h]]) { const t = ys.find((g) => Math.abs(ny + off - g) <= tol); if (t != null) { ny = Math.round(t - off); guides.push({ y: t }); break; } }
  return [nx, ny];
}
canvas.addEventListener("mousemove", (ev) => {
  const [mx, my] = pt(ev);
  $("#statusLine").textContent = `x ${Math.round(mx)}  y ${Math.round(my)}` + (selEl() ? `   ·   ${selEl().name}: ${selEl().x}, ${selEl().y}  ${selEl().w}×${selEl().h}   ·   frecce = sposta, Canc = elimina` : "   ·   clic su un elemento per selezionarlo, trascinalo per spostarlo");
});

// ---------- undo / change tracking ----------
function snapshot() { undo.push(JSON.stringify(P)); if (undo.length > 100) undo.shift(); redo.length = 0; }
function changed(full = true) {
  dirty = true; lastPrg = null;
  try { localStorage.setItem("studio-autosave", JSON.stringify({ fileName, P })); } catch (e) { /* storage full or blocked: autosave is only a convenience */ }
  updateTitle();
  if (full) { drawLayers(); drawScenarioBar(); renderTab(); }
}
function updateTitle() {
  document.title = `${dirty ? "• " : ""}${P.name} — Face Studio`;
  $(".brand").textContent = `◧ ${P.name}${dirty ? " •" : ""}`;
  $(".brand").title = fileName ? `studio/projects/${fileName}.json` + (dirty ? " (modifiche non salvate)" : "") : "Non ancora salvato";
}
function doUndo() { if (!undo.length) return; redo.push(JSON.stringify(P)); P = JSON.parse(undo.pop()); afterLoad(false); }
function doRedo() { if (!redo.length) return; undo.push(JSON.stringify(P)); P = JSON.parse(redo.pop()); afterLoad(false); }

// ---------- layers ----------
function select(id) { sel = id; drawLayers(); if (tab !== "props" && id) tab = "props"; renderTabs(); renderTab(); }
function drawLayers() {
  const box = $("#layers"); box.textContent = "";
  [...P.elements].reverse().forEach((e) => {
    const sc = (e.scenarios || []).map((id) => P.scenarios.find((s) => s.id === id)).filter(Boolean);
    box.append(h("div", { class: "row" + (e.id === sel ? " sel" : "") + (e.hidden ? " off" : ""), onclick: () => select(e.id),
      ondblclick: () => { const n = prompt("Nome del livello", e.name); if (n) { snapshot(); e.name = n; changed(); } } },
      h("span", { class: "ic" }, TYPES[e.type]?.icon || "?"),
      h("span", { class: "nm", title: e.name }, e.name),
      e.show === "aod" ? h("span", { class: "badge", title: "solo schermo sempre acceso" }, "AOD") : e.show === "both" ? h("span", { class: "badge", title: "sveglio + AOD" }, "+AOD") : null,
      +e.blinkMs > 0 ? h("span", { class: "badge", title: "lampeggia" }, "✱") : null,
      ...sc.map((s) => h("span", { class: "dot", style: `background:${s.color}`, title: "solo in: " + s.name })),
      h("button", { title: "Su", onclick: (ev) => { ev.stopPropagation(); move(e, 1); } }, "▲"),
      h("button", { title: "Giù", onclick: (ev) => { ev.stopPropagation(); move(e, -1); } }, "▼"),
      h("button", { title: e.locked ? "Sblocca" : "Blocca", onclick: (ev) => { ev.stopPropagation(); snapshot(); e.locked = !e.locked; changed(); } }, e.locked ? "🔒" : "🔓"),
      h("button", { title: e.hidden ? "Mostra" : "Nascondi", onclick: (ev) => { ev.stopPropagation(); snapshot(); e.hidden = !e.hidden; changed(); } }, e.hidden ? "◌" : "●")));
  });
}
function move(e, d) {
  const i = P.elements.indexOf(e), j = i + d;
  if (j < 0 || j >= P.elements.length) return;
  snapshot(); P.elements.splice(i, 1); P.elements.splice(j, 0, e); changed();
}
function newId() { let i = 1; while (P.elements.some((e) => e.id === "e" + i)) i++; return "e" + i; }
function addElement(type) {
  snapshot();
  const e = Object.assign({ id: newId(), type, name: TYPES[type].label, scenarios: [], show: "awake", blinkMs: 0 }, TYPES[type].make());
  if (type === "sprite" && e.anims.length) { const s = P.sprites[e.anims[0]]; e.w = s.cols * e.scale; e.h = s.rows * e.scale; }
  P.elements.push(e); sel = e.id; changed();
}
function duplicate() {
  const e = selEl(); if (!e) return;
  snapshot(); const c = clone(e); c.id = newId(); c.name += " copia"; c.x += 10; c.y += 10;
  P.elements.splice(P.elements.indexOf(e) + 1, 0, c); sel = c.id; changed();
}
function removeSel() { const e = selEl(); if (!e) return; snapshot(); P.elements.splice(P.elements.indexOf(e), 1); sel = null; changed(); }

// ---------- scenario bar ----------
function drawScenarioBar() {
  const bar = $("#scenarioBar"); bar.textContent = "";
  const act = activeScenario();
  bar.append(h("span", { class: "dim" }, "Scenario: "));
  bar.append(h("span", { class: "chip" + (!sim.force ? " on" : ""), style: !sim.force ? "background:#555" : "", onclick: () => { sim.force = ""; drawScenarioBar(); } }, "⟳ Automatico"));
  for (const s of P.scenarios) {
    const on = act === s.id;
    bar.append(h("span", { class: "chip" + (on ? " on" : ""), style: on ? `background:${s.color};border-color:${s.color}` : "", title: s.when.length ? "clic: forza questo scenario" : "scenario di riserva",
      onclick: () => { sim.force = sim.force === s.id ? "" : s.id; drawScenarioBar(); } }, h("span", { class: "dot", style: `background:${s.color}` }), s.name));
  }
  bar.append(h("span", { style: "margin-left:auto", class: "dim" }, " Modalità: "),
    h("span", { class: "chip" + (!sim.aod ? " on" : ""), style: !sim.aod ? "background:#555" : "", onclick: () => { sim.aod = false; drawScenarioBar(); } }, "☀ Sveglio"),
    h("span", { class: "chip" + (sim.aod ? " on" : ""), style: sim.aod ? "background:#555" : "", onclick: () => { sim.aod = true; drawScenarioBar(); } }, "☾ Sempre acceso"),
    h("span", { class: "chip", title: "Simula di alzare il polso", onclick: glance }, "👁 Sguardo"),
    h("span", { class: "chip", title: "Simula il ritorno al quadrante (da un'attività, un menu o un widget)", onclick: restartAnim }, "↩ Ritorno al quadrante"));
}

// ---------- right tabs ----------
const TABS = [["props", "Proprietà"], ["scen", "Scenari"], ["sim", "Simulazione"], ["web", "Dati web"], ["sprites", "Animazioni"], ["checks", "Controlli"], ["guide", "❔ Guida"]];
function renderTabs() {
  const t = $("#tabs"); t.textContent = "";
  for (const [id, l] of TABS) t.append(h("button", { class: tab === id ? "on" : "", onclick: () => { tab = id; renderTabs(); renderTab(); } }, l));
}
function renderTab() {
  const b = $("#tabBody");
  if (document.activeElement && b.contains(document.activeElement) && document.activeElement.matches("input[type=text],textarea")) return; // don't steal focus while typing
  b.textContent = "";
  ({ props: tabProps, scen: tabScen, sim: tabSim, web: tabWeb, sprites: tabSprites, checks: tabChecks, guide: tabGuide })[tab](b);
}
// a field bound to obj[key]; numbers stay numbers
function field(obj, key, type = "text", opts = {}) {
  const set = (v) => { snapshot(); obj[key] = v; opts.after && opts.after(); changed(false); drawLayers(); if (opts.rerender) renderTab(); };
  if (type === "select") return h("select", { onchange: (e) => set(e.target.value) }, opts.options.map(([v, l]) => h("option", { value: v, selected: String(obj[key] ?? "") === String(v) }, l)));
  if (type === "check") return h("input", { type: "checkbox", checked: !!obj[key], onchange: (e) => set(e.target.checked) });
  if (type === "color") return h("input", { type: "color", value: obj[key] || "#000000", onclick: () => snapshot(), oninput: (e) => { obj[key] = e.target.value.toUpperCase(); changed(false); drawLayers(); } });
  if (type === "number") return h("input", { type: "number", value: obj[key] ?? "", step: opts.step || 1, onchange: (e) => set(e.target.value === "" ? "" : Number(e.target.value)) });
  return h("input", { type: "text", value: obj[key] ?? "", style: "width:100%", onchange: (e) => set(e.target.value) });
}
const row = (label, ...input) => [h("label", {}, label), h("div", { class: "inline" }, ...input)];
function varSelect(obj, key, after) {
  return field(obj, key, "select", { options: [["", "—"], ...varCatalog().map((v) => [v.n, `${v.g} › ${v.l}`])], after });
}
function insertVarTool(input, obj, key) {
  const vs = h("select", {}, varCatalog().map((v) => h("option", { value: v.n }, `${v.g} › ${v.l}`)));
  const fs = h("select", {}, FILTERS.map(([v, l]) => h("option", { value: v }, l)));
  return h("div", { class: "inline full" }, vs, fs, h("button", { class: "small", onclick: () => {
    const ins = `{${vs.value}${fs.value ? "|" + fs.value : ""}}`, s = input.selectionStart ?? input.value.length;
    snapshot(); obj[key] = input.value.slice(0, s) + ins + input.value.slice(input.selectionEnd ?? s); changed();
  } }, "+ inserisci"));
}
function tabProps(b) {
  const e = selEl();
  if (!e) {
    b.append(h("h3", {}, "Progetto"), h("div", { class: "form" },
      ...row("Nome", field(P, "name")),
      ...row("Sfondo", field(P, "background", "color")),
      ...row("Tick animaz. ms", field(P, "tickMs", "number"), h("small", {}, "90 = come le GIF di Clawd")),
      ...row("Animazioni partono", seg(P, "animTrigger", [["glance", "a ogni sguardo"], ["show", "solo al ritorno"]])),
      ...row("Ripetizione", seg(P, "animOnce", [[false, "in loop"], [true, "una volta"]])),
      h("p", { class: "help full" }, "“Solo al ritorno”: l'animazione parte quando torni al quadrante da un'attività, un menu o un widget, non quando alzi il polso. “Una volta”: si ferma dopo un giro. Entrambe risparmiano un po' di batteria (meno lavoro del processore); lo schermo però resta acceso lo stesso tempo, quindi il guadagno è piccolo."),
      ...row("Spost. AOD", field(P, "aodShift", "check"), h("small", {}, "sposta l'immagine sempre-accesa ogni minuto")),
      ...row("ID app", field(P, "appId"), h("button", { class: "small", onclick: () => { snapshot(); P.appId = crypto.randomUUID(); changed(); } }, "nuovo"))),
      h("p", { class: "help" }, "Seleziona un elemento sullo schermo o nei livelli per modificarlo. Tasti: frecce = sposta (Maiusc ×10), Canc = elimina, Ctrl+D = duplica, Ctrl+Z / Ctrl+Y."),
      h("p", { class: "help" }, "Due quadranti con lo stesso ID app si sostituiscono sull'orologio: usa “nuovo” per una copia indipendente."));
    return;
  }
  const f = h("div", { class: "form" });
  f.append(...row("Nome", field(e, "name")),
    ...row("Posizione", h("span", { class: "dim" }, "x"), field(e, "x", "number"), h("span", { class: "dim" }, "y"), field(e, "y", "number")),
    ...(fixedSize(e) ? [] : row("Dimensione", h("span", { class: "dim" }, "l"), field(e, "w", "number"), h("span", { class: "dim" }, "a"), field(e, "h", "number"))),
    ...row("Allinea", ...[["⇤", () => e.x = 0], ["↔", () => e.x = Math.round((P.width - e.w) / 2)], ["⇥", () => e.x = P.width - e.w], ["↕", () => e.y = Math.round((P.height - e.h) / 2)]]
      .map(([l, fn]) => h("button", { class: "small", onclick: () => { snapshot(); fn(); changed(); } }, l))));
  const T = e.type;
  if (T === "text") {
    const prev = h("div", { class: "preview full", title: "Anteprima con i dati della simulazione" }, tpl(e.text));
    const inp = h("textarea", { rows: 2, oninput: (ev) => { prev.textContent = tpl(ev.target.value); }, onchange: (ev) => { snapshot(); e.text = ev.target.value; changed(); } }, e.text);
    f.append(h("label", { class: "full" }, "Testo — {variabile|filtro} viene sostituito dal dato"), h("div", { class: "full" }, inp), prev, insertVarTool(inp, e, "text"),
      ...row("Font", field(e, "font", "select", { options: Object.entries(FONTS).map(([k, v]) => [k, v.label]), after: () => { e.h = FONTS[e.font].h; } })),
      ...row("Colore", field(e, "color", "color")),
      ...row("Allineam.", field(e, "justify", "select", { options: [["left", "sinistra"], ["center", "centro"], ["right", "destra"]] })));
    if (FONTS[e.font]?.num) f.append(h("p", { class: "help full warn" }, "I font NUMERI sull'orologio hanno solo cifre e pochi simboli: le lettere non compaiono."));
  } else if (T === "pixeltime") {
    f.append(...row("Scala", field(e, "scale", "number", { after: () => { e.w = 25 * e.scale; e.h = 7 * e.scale; } })),
      ...row("Colore", field(e, "color", "color")), ...row("Alone", field(e, "glow", "color"), h("button", { class: "small", onclick: () => { snapshot(); e.glow = ""; changed(); } }, "nessuno")),
      ...row("Due punti", field(e, "colonBlink", "check"), h("small", {}, "lampeggiano")));
  } else if (T === "bar") {
    f.append(...row("Valore", varSelect(e, "var")), ...row("Massimo", field(e, "max"), h("small", {}, "numero o dato, es. act.stepGoal")),
      ...row("Segmenti", field(e, "segments", "number"), h("small", {}, "0 = barra piena")),
      ...row("Colore", field(e, "color", "color"), h("span", { class: "dim" }, "fondo"), field(e, "bg", "color")),
      ...row("Allarme da", field(e, "warnAt", "number"), field(e, "warnColor", "color")), ...row("Raggio", field(e, "radius", "number")));
  } else if (T === "rect" || T === "panel") {
    if (T === "rect") f.append(...row("Pieno", field(e, "fill", "check")));
    f.append(...row("Colore", field(e, "color", "color")), ...row("Raggio", field(e, "radius", "number")), ...row("Spessore", field(e, "pen", "number")));
    if (T === "panel") f.append(...row("Titolo", field(e, "title")), ...row("Col. titolo", field(e, "titleColor", "color")),
      ...row("Font", field(e, "font", "select", { options: Object.entries(FONTS).filter(([, v]) => !v.num).map(([k, v]) => [k, v.label]) })));
  } else if (T === "sprite") {
    const names = Object.keys(P.sprites);
    const fit = () => { const s = P.sprites[e.anims[0]]; if (s) { e.w = s.cols * e.scale; e.h = s.rows * e.scale; } };
    f.append(...row("Scala", field(e, "scale", "number", { after: fit })),
      h("label", { class: "full" }, "Animazioni (più di una = cambia a ogni sguardo)"),
      h("div", { class: "chips full" }, (e.anims || []).map((a, i) => h("span", { class: "badge", title: "clic per togliere", onclick: () => { snapshot(); e.anims.splice(i, 1); fit(); changed(); } }, a + " ✕"))),
      h("div", { class: "inline full" }, names.length ? h("select", { id: "addAnim" }, names.map((n) => h("option", { value: n }, n))) : h("span", { class: "dim" }, "Importa prima un'animazione (scheda Animazioni)"),
        names.length ? h("button", { class: "small", onclick: () => { snapshot(); (e.anims = e.anims || []).push($("#addAnim").value); fit(); changed(); } }, "+ aggiungi") : null));
  } else if (T === "scanlines") {
    f.append(...row("Passo px", field(e, "step", "number")), ...row("Colore", field(e, "color", "color")),
      h("p", { class: "help full" }, "Disegna una riga ogni N pixel sopra ciò che sta sotto nei livelli: effetto monitor CRT, e meno pixel accesi sull'AMOLED."));
  }
  f.append(h("h3", { class: "full", style: "margin-top:10px" }, "Quando si vede"),
    h("label", {}, "Scenari"), h("div", { class: "chips" }, P.scenarios.map((s) => h("label", { class: "badge", style: `background:${s.color}44` },
      h("input", { type: "checkbox", checked: (e.scenarios || []).includes(s.id), onchange: (ev) => { snapshot(); e.scenarios = ev.target.checked ? [...(e.scenarios || []), s.id] : e.scenarios.filter((x) => x !== s.id); changed(); } }), " " + s.name))),
    h("small", { class: "full" }, "Nessuno spuntato = in tutti gli scenari."),
    ...row("Schermo", field(e, "show", "select", { options: [["awake", "solo sveglio"], ["aod", "solo sempre acceso"], ["both", "entrambi"]] })),
    ...row("Lampeggio ms", field(e, "blinkMs", "number"), h("small", {}, "0 = fisso")),
    h("div", { class: "inline full", style: "margin-top:10px" }, h("button", { onclick: duplicate }, "Duplica"), h("button", { class: "danger", onclick: removeSel }, "Elimina")));
  b.append(h("h3", {}, `${TYPES[T].icon} ${TYPES[T].label}`), f);
}

function tabScen(b) {
  const act = activeScenario();
  b.append(h("datalist", { id: "varList" }, varCatalog().map((v) => h("option", { value: v.n }, v.l))));
  b.append(h("p", { class: "help" }, "Lo scenario attivo è il primo, dall'alto, con tutte le condizioni vere. Quello senza condizioni fa da riserva. Ogni elemento può comparire solo in certi scenari (scheda Proprietà)."));
  P.scenarios.forEach((s, i) => {
    const card = h("div", { class: "card", style: act === s.id ? `border-color:${s.color}` : "" },
      h("h4", {}, field(s, "color", "color"), field(s, "name"), act === s.id ? h("span", { class: "badge", style: `background:${s.color}` }, "attivo") : null,
        h("button", { class: "small", title: "Priorità più alta", onclick: () => { if (i) { snapshot(); P.scenarios.splice(i - 1, 0, P.scenarios.splice(i, 1)[0]); changed(); } } }, "▲"),
        h("button", { class: "small", onclick: () => { if (i < P.scenarios.length - 1) { snapshot(); P.scenarios.splice(i + 1, 0, P.scenarios.splice(i, 1)[0]); changed(); } } }, "▼"),
        h("button", { class: "small danger", onclick: () => { snapshot(); P.scenarios.splice(i, 1); P.elements.forEach((e) => e.scenarios = (e.scenarios || []).filter((x) => x !== s.id)); changed(); } }, "✕")));
    s.when.forEach((c, k) => card.append(h("div", { class: "cond" }, varSelect(c, "var", () => renderTab()),
      field(c, "op", "select", { options: OPS, rerender: true }),
      ["missing", "present"].includes(c.op) ? h("span") : h("input", { type: "text", value: c.value ?? "", list: "varList", title: "Numero, testo, oppure il nome di un altro dato (es. act.stepGoal)", onchange: (ev) => { snapshot(); c.value = num(ev.target.value) ?? ev.target.value; changed(false); } }),
      h("button", { class: "small", onclick: () => { snapshot(); s.when.splice(k, 1); changed(); } }, "✕"))));
    card.append(h("div", { class: "inline" }, h("button", { class: "small", onclick: () => { snapshot(); s.when.push({ var: "battery", op: "<", value: 20 }); changed(); } }, "+ condizione"),
      s.when.length > 1 ? seg(s, "mode", [["all", "tutte vere"], ["any", "almeno una"]]) : h("small", {}, s.when.length ? "" : "nessuna condizione: riserva"),
      h("button", { class: "small", style: "margin-left:auto", onclick: () => { sim.force = s.id; drawScenarioBar(); } }, "anteprima")));
    b.append(card);
  });
  const pre = h("select", { onchange: (ev) => { const p = SCEN_PRESETS[ev.target.value]; if (p) addScenario(p); } },
    h("option", { value: "" }, "+ Aggiungi scenario…"), Object.entries(SCEN_PRESETS).map(([k, p]) => h("option", { value: k }, p.name)));
  b.append(pre, h("small", { class: "dim" }, "  poi in Proprietà › Quando si vede scegli gli elementi da mostrare"));
  b.append(h("p", { class: "help" }, "Suggerimenti: “entro N s” è vero se un orario Unix è più recente di N secondi (es. dati freschi). Per un O logico crea due scenari con gli stessi elementi."));
}

function tabSim(b) {
  ensureSimVars();
  b.append(h("div", { class: "form" },
    ...row("Animazioni", h("button", { class: "small", onclick: () => { if (sim.frozen == null) sim.frozen = tickNow(); else { sim.t0 = performance.now() - sim.frozen * (P.tickMs || 90); sim.frozen = null; } renderTab(); } }, sim.frozen == null ? "⏸ pausa" : "▶ riprendi"),
      h("button", { class: "small", onclick: glance }, "👁 sguardo"), h("button", { class: "small", onclick: restartAnim }, "↩ ritorno")),
    ...row("Ora reale", h("input", { type: "checkbox", checked: sim.realTime, onchange: (e) => { sim.realTime = e.target.checked; } }), h("small", {}, "usa l'orologio del PC")),
    ...row("Formato 24h", h("input", { type: "checkbox", checked: sim.h24, onchange: (e) => { sim.h24 = e.target.checked; } }))));
  const grid = h("div", { class: "vars" });
  let g = null;
  const add = (group, name, label, min, max) => {
    if (group !== g) { g = group; grid.append(h("div", { class: "grp" }, group)); }
    const inp = h("input", { type: "text", value: sim.vars[name] ?? "", oninput: (e) => { sim.vars[name] = e.target.value; if (rng) rng.value = e.target.value; } });
    let rng = null;
    grid.append(h("label", { title: name }, label), inp);
    if (min != null) { rng = h("input", { type: "range", min, max, value: num(sim.vars[name]) ?? min, oninput: (e) => { sim.vars[name] = Number(e.target.value); inp.value = e.target.value; } }); grid.append(rng); }
    if (/(_at|ts|sr|wr|reset)$/.test(name)) grid.append(h("div", { class: "inline", style: "grid-column:1/-1;margin-bottom:4px" }, ...[["ora", 0], ["−5m", -300], ["+2h", 7200], ["+3g", 259200]].map(([l, d]) =>
      h("button", { class: "small", onclick: () => { sim.vars[name] = nowS() + d; inp.value = sim.vars[name]; } }, l))));
  };
  for (const [gr, n, l, , mn, mx] of BUILTIN_VARS) add(gr, n, l, mn, mx);
  for (const s of P.sources || []) { for (const f of s.fields || []) add("Web: " + s.id, `web.${s.id}.${f.name}`, f.name); add("Web: " + s.id, `web.${s.id}._at`, "ultimo agg."); }
  b.append(grid, h("p", { class: "help" }, "Vuoto = dato assente (come quando il telefono non ha ancora risposto). I valori Unix sono secondi dal 1970: usa i pulsanti per impostarli rispetto ad adesso."));
}

function tabWeb(b) {
  b.append(h("p", { class: "help" }, "Come Clawdmeter: l'orologio chiede questi indirizzi tramite il telefono ogni 5 minuti (minimo Garmin), anche a quadrante non guardato. Solo https. Ogni campo diventa una variabile web.<id>.<campo> usabile in testi, barre e scenari."));
  (P.sources || []).forEach((s, i) => {
    const out = h("div");
    const card = h("div", { class: "card" },
      h("h4", {}, "ID", field(s, "id", "text", { after: () => renameSourceVars() }), h("button", { class: "small danger", onclick: () => { snapshot(); P.sources.splice(i, 1); changed(); } }, "✕")),
      h("div", { class: "form" },
        ...row("URL", field(s, "url")),
        ...row("Formato", field(s, "format", "select", { options: [["csv", "testo / CSV"], ["json", "JSON"]], rerender: true })),
        ...(s.format === "json" ? [] : [...row("Prefisso", field(s, "prefix")), ...row("Separatore", field(s, "sep"))]),
        h("label", { class: "full" }, s.format === "json" ? "Campi (nome ← percorso nel JSON, es. current.temperature_2m)" : "Campi, nell'ordine in cui arrivano"),
        h("div", { class: "full" }, (s.fields || []).map((fl, k) => h("div", { class: "inline", style: "margin-bottom:3px" }, field(fl, "name"),
          s.format === "json" ? field(fl, "path") : null,
          h("button", { class: "small", onclick: () => { snapshot(); s.fields.splice(k, 1); changed(); } }, "✕"))),
          h("button", { class: "small", onclick: () => { snapshot(); (s.fields = s.fields || []).push({ name: "campo" + ((s.fields || []).length + 1), path: "" }); changed(); } }, "+ campo")),
        h("label", { class: "full" }, "Intestazioni HTTP (una per riga, Nome: valore)"),
        h("textarea", { class: "full", rows: 2, onchange: (ev) => { snapshot(); s.headers = Object.fromEntries(ev.target.value.split("\n").filter((l) => l.includes(":")).map((l) => [l.split(":")[0].trim(), l.slice(l.indexOf(":") + 1).trim()])); changed(); } },
          Object.entries(s.headers || {}).map(([k, v]) => `${k}: ${v}`).join("\n"))),
      h("div", { class: "inline", style: "margin-top:6px" }, h("button", { onclick: () => testSource(s, out) }, "▶ Prova adesso")), out);
    b.append(card);
  });
  b.append(h("div", { class: "inline" },
    h("button", { onclick: () => addSource({ id: "claude", url: "https://ntfy.sh/IL-TUO-TOPIC/raw?poll=1&since=latest", format: "csv", prefix: "v1,", sep: ",", fields: ["s", "sr", "w", "wr", "busy", "alert", "ts"].map((n) => ({ name: n })), headers: {} }) }, "+ Clawdmeter (ntfy)"),
    h("button", { onclick: () => addSource({ id: "meteo", url: "https://api.open-meteo.com/v1/forecast?latitude=45.46&longitude=9.19&current=temperature_2m,wind_speed_10m", format: "json", fields: [{ name: "temp", path: "current.temperature_2m" }, { name: "vento", path: "current.wind_speed_10m" }], headers: {} }) }, "+ Meteo (JSON)"),
    h("button", { onclick: () => addSource({ id: "dati", url: "https://", format: "json", fields: [], headers: {} }) }, "+ Vuota")));
  b.append(h("p", { class: "help" }, "Limiti Garmin: il telefono deve essere connesso; la risposta deve stare in memoria (sorgenti piccole); in JSON vengono salvati solo i campi elencati."));
}
function addSource(s) {
  snapshot(); P.sources = P.sources || [];
  let id = s.id, n = 2; while (P.sources.some((x) => x.id === id)) id = s.id + n++;
  s.id = id; P.sources.push(s); ensureSimVars(); changed();
}
function renameSourceVars() { ensureSimVars(); }
async function testSource(s, out) {
  out.textContent = "…";
  const r = await api("/api/fetch", { url: s.url, headers: s.headers || {} });
  if (r.error) { out.textContent = r.error; return; }
  const vals = parseSourceBody(s, r.body);
  out.textContent = "";
  out.append(h("div", { class: r.ok ? "ok" : "bad" }, `HTTP ${r.status} · ${r.type || "?"}${r.https ? "" : " · ⚠ non https: Garmin lo rifiuterà"}`),
    h("pre", { class: "out" }, r.body.slice(0, 1500)),
    vals ? h("table", { class: "kv" }, Object.entries(vals).map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", {}, v == null ? "— (non trovato)" : String(v))))) : h("div", { class: "warn" }, "Non riesco a leggere i campi: controlla formato, prefisso o percorsi."),
    vals ? h("button", { class: "small", onclick: () => { for (const [k, v] of Object.entries(vals)) sim.vars[`web.${s.id}.${k}`] = v ?? ""; sim.vars[`web.${s.id}._at`] = nowS(); log(`Valori di ${s.id} copiati nella simulazione`); } }, "Usa questi valori nella simulazione") : null);
}
function parseSourceBody(s, body) {
  const out = {};
  if (s.format === "json") {
    let j; try { j = JSON.parse(body); } catch { return null; }
    for (const f of s.fields || []) { let v = j; for (const k of (f.path || f.name).split(".")) v = v == null ? null : v[/^\d+$/.test(k) ? +k : k]; out[f.name] = typeof v === "object" ? null : v; }
    return out;
  }
  let line = body.split("\n")[0];
  if (s.prefix) { if (!line.startsWith(s.prefix)) return null; line = line.slice(s.prefix.length); }
  const parts = line.split(s.sep || ",");
  (s.fields || []).forEach((f, i) => { const p = parts[i]; out[f.name] = p === undefined ? null : num(p) ?? p; });
  return out;
}

function tabSprites(b) {
  const file = h("input", { type: "file", accept: ".gif,.png,.json" });
  const cols = h("input", { type: "number", value: 55, min: 1, max: 63 }), rows = h("input", { type: "number", value: 37, min: 1, max: 63 });
  const auto = h("input", { type: "checkbox", checked: true });
  const pal = ["#2E2E2E", "#D97757", "#BF694D", "#8B8B8B"].map((c) => h("input", { type: "color", value: c }));
  const name = h("input", { type: "text", placeholder: "NOME", style: "width:110px" });
  b.append(h("div", { class: "card" }, h("h4", {}, "Importa GIF / PNG / Lottie"),
    h("div", { class: "form" }, ...row("File", file), ...row("Nome", name), ...row("Griglia", cols, "×", rows, h("small", {}, "pixel grandi, max 63")),
      ...row("Colori auto", auto, h("small", {}, "altrimenti questi 4:")), h("label", {}, "Tavolozza"), h("div", { class: "swatches" }, pal),
      h("p", { class: "help full" }, "La GIF viene campionata sulla griglia: usa pixel art con sfondo trasparente. Colore 1 = inchiostro (i quasi-neri), 2-4 = gli altri, scelti per vicinanza. Il primo e l'ultimo frame identici si ripetono: le pause restano.")),
    h("button", { class: "accent", onclick: (ev) => busy(ev.currentTarget, async () => {
      const f = file.files[0]; if (!f) return toast("Scegli prima un file", "warn");
      const n = await importSpriteFile(f, { cols: +cols.value, rows: +rows.value, palette: auto.checked ? null : pal.map((p) => p.value.toUpperCase()), name: name.value });
      if (n) { changed(); toast(`Animazione ${n}: ${P.sprites[n].frames.length} frame, ${P.sprites[n].bytes} byte. Usala con un elemento Animazione.`, "ok", 5000); }
    }) }, "Importa"), h("small", { class: "dim" }, "  oppure trascina il file sulla finestra")));
  for (const [n, s] of Object.entries(P.sprites)) {
    const cv = h("canvas", { class: "spriteThumb", width: s.cols * 3, height: s.rows * 3 });
    const used = P.elements.filter((e) => (e.anims || []).includes(n)).length;
    b.append(h("div", { class: "card" },
      h("h4", {}, h("span", {}, n), h("small", {}, `${s.cols}×${s.rows} · ${s.frames.length} frame · ${s.bytes} B · usata ${used}×`),
        h("button", { class: "small", style: "margin-left:auto", onclick: () => { const nn = prompt("Nuovo nome", n); if (!nn || nn === n || P.sprites[nn]) return; snapshot(); P.sprites[nn] = P.sprites[n]; delete P.sprites[n]; P.elements.forEach((e) => e.anims = (e.anims || []).map((a) => a === n ? nn : a)); changed(); } }, "rinomina"),
        h("button", { class: "small danger", onclick: () => { if (used && !confirm(`${n} è usata da ${used} elementi. Eliminarla?`)) return; snapshot(); delete P.sprites[n]; changed(); } }, "✕")),
      h("div", { class: "inline" }, cv, h("div", {}, h("small", {}, "Colori (modificabili):"), h("div", { class: "swatches" }, s.palette.map((c, i) => h("input", { type: "color", value: c, onclick: () => snapshot(), oninput: (e) => { s.palette[i] = e.target.value.toUpperCase(); changed(false); } })))))));
    thumbs.push([cv, s]);
  }
}
const thumbs = [];
setInterval(() => {
  for (let i = thumbs.length - 1; i >= 0; i--) {
    const [cv, s] = thumbs[i];
    if (!cv.isConnected) { thumbs.splice(i, 1); continue; }
    const c = cv.getContext("2d"), seq = spriteSeq(s);
    c.fillStyle = "#000"; c.fillRect(0, 0, cv.width, cv.height);
    drawSprite(c, s, seq[Math.floor(performance.now() / (P.tickMs || 90)) % seq.length], 0, 0, 3);
  }
}, 60);

function tabChecks(b) {
  const items = [];
  const add = (st, msg) => items.push([st, msg]);
  // AOD: Garmin's burn-in rule is at most ~10% of pixels lit in always-on mode
  const off = document.createElement("canvas"); off.width = P.width; off.height = P.height;
  const oc = off.getContext("2d"), wasAod = sim.aod; sim.aod = true;
  for (const s of P.scenarios) {
    render(oc, { scenario: s.id, tick: 0, clean: true });
    const d = oc.getImageData(0, 0, P.width, P.height).data; let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 24) lit++;
    const pct = 100 * lit / (P.width * P.height);
    add(pct <= 10 ? "ok" : "bad", `Schermo sempre acceso, “${s.name}”: ${pct.toFixed(1)}% pixel accesi (limite ~10%)`);
  }
  sim.aod = wasAod;
  if (!P.elements.some((e) => e.show === "aod" || e.show === "both")) add("warn", "Nessun elemento per lo schermo sempre acceso: resterà nero.");
  const spriteBytes = Object.values(P.sprites).reduce((a, s) => a + s.bytes, 0);
  const est = 30000 + spriteBytes * 1.3 + P.elements.length * 600;
  add(est < MEM_LIMIT * .8 ? "ok" : est < MEM_LIMIT ? "warn" : "bad", `Memoria stimata ~${Math.round(est / 1024)} KB su ${MEM_LIMIT / 1024} KB (animazioni ${Math.round(spriteBytes / 1024)} KB). Il dato preciso: simulatore › File › View Memory.`);
  if (lastSize) add("ok", `Ultima compilazione: ${Math.round(lastSize / 1024)} KB di file .prg`);
  const c2 = document.createElement("canvas").getContext("2d");
  for (const e of P.elements) {
    if (+e.x < 0 || +e.y < 0 || +e.x + +e.w > P.width || +e.y + +e.h > P.height) add("warn", `“${e.name}” esce dallo schermo`);
    if (e.type === "text") {
      setFont(c2, e.font); const wpx = c2.measureText(tpl(e.text)).width;
      if (wpx > +e.w + 4) add("warn", `“${e.name}”: il testo (${Math.round(wpx)} px) è più largo del riquadro (${e.w} px)`);
      if (FONTS[e.font]?.num && /[A-Za-z]/.test(tpl(e.text))) add("bad", `“${e.name}”: font numerico con lettere, sull'orologio non compariranno`);
    }
    for (const m of String(e.text || "") .matchAll(VAR_RE)) if (!varCatalog().some((v) => v.n === m[1])) add("bad", `“${e.name}”: variabile sconosciuta {${m[1]}}`);
    if (e.type === "bar" && !varCatalog().some((v) => v.n === e.var)) add("bad", `“${e.name}”: barra senza variabile valida`);
    if (e.type === "sprite" && !(e.anims || []).some((a) => P.sprites[a])) add("bad", `“${e.name}”: nessuna animazione valida`);
  }
  for (const s of P.sources || []) if (!/^https:\/\//.test(s.url)) add("bad", `Dati web “${s.id}”: l'indirizzo deve iniziare con https://`);
  if (!P.scenarios.some((s) => !s.when.length)) add("warn", "Nessuno scenario di riserva (senza condizioni): se nessuna condizione è vera, gli elementi legati agli scenari spariscono.");
  for (const s of P.scenarios) if (!P.elements.some((e) => (e.scenarios || []).includes(s.id))) add("warn", `Scenario “${s.name}” non ha elementi dedicati (va bene se è voluto).`);
  if (!P.appId) add("warn", "ID app vuoto: ne verrà generato uno a ogni compilazione (l'orologio lo vedrà come un quadrante nuovo). Impostalo in Proprietà.");
  b.append(h("h3", {}, "Controlli"), ...items.map(([st, m]) => h("div", { class: "check" }, h("span", { class: "st " + st }, st === "ok" ? "✓" : st === "warn" ? "⚠" : "✗"), h("span", {}, m))),
    h("div", { class: "inline", style: "margin-top:8px" }, h("button", { onclick: () => renderTab() }, "Ricontrolla"),
      h("button", { onclick: (ev) => busy(ev.currentTarget, build) }, "Prova a compilare")));
}

// ---------- files / build ----------
function afterLoad(resetSel = true) {
  P.sources = P.sources || []; P.sprites = P.sprites || {}; P.scenarios = P.scenarios || []; P.elements = P.elements || [];
  if (resetSel) sel = null;
  ensureSimVars(); fitZoom(); drawLayers(); drawScenarioBar(); renderTabs(); renderTab(); updateTitle();
}
async function loadList() {
  const r = await api("/api/projects");
  $("#newSel").replaceChildren(h("option", { value: "" }, "Nuovo…"), ...r.templates.map((t) => h("option", { value: t }, "da modello: " + t)));
  $("#openSel").replaceChildren(h("option", { value: "" }, "Apri…"), ...r.projects.map((t) => h("option", { value: t }, t)));
}
function confirmDiscard() { return !dirty || confirm("Ci sono modifiche non salvate. Continuare?"); }
$("#newSel").onchange = async (e) => {
  const t = e.target.value; e.target.value = ""; if (!t || !confirmDiscard()) return;
  P = await api("/api/template/" + encodeURIComponent(t)); P.appId = crypto.randomUUID(); fileName = null; dirty = false; sim.vars = {}; undo.length = 0; afterLoad(); log(`Nuovo progetto dal modello ${t}`);
};
$("#openSel").onchange = async (e) => {
  const t = e.target.value; e.target.value = ""; if (!t || !confirmDiscard()) return;
  P = await api("/api/project/" + encodeURIComponent(t)); fileName = t; dirty = false; sim.vars = {}; undo.length = 0; afterLoad(); log(`Aperto ${t}`);
};
async function save(as) {
  let n = fileName;
  if (as || !n) { n = prompt("Nome del file di progetto", n || P.name); if (!n) return; }
  const r = await api("/api/save", { name: n, project: P });
  if (r.ok) { fileName = n; dirty = false; updateTitle(); loadList(); toast(`Salvato (studio/projects/${n}.json)`, "ok", 2500); } else toast(r.error, "bad");
}
$("#saveBtn").onclick = () => save(false);
$("#saveAsBtn").onclick = () => save(true);
$("#exportBtn").onclick = () => { const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(P, null, 1)], { type: "application/json" })), download: (fileName || P.name) + ".json" }); a.click(); };
$("#importBtn").onclick = () => $("#fileInput").click();
$("#fileInput").onchange = async (e) => { const f = e.target.files[0]; if (!f || !confirmDiscard()) return; try { P = JSON.parse(await f.text()); fileName = null; sim.vars = {}; afterLoad(); log(`Importato ${f.name}`); } catch (err) { log("File non valido: " + err.message, "bad"); } e.target.value = ""; };
$("#undoBtn").onclick = doUndo; $("#redoBtn").onclick = doRedo;
$("#zoomIn").onclick = () => { zoom = Math.min(4, zoom + .25); resizeCanvas(); };
$("#zoomOut").onclick = () => { zoom = Math.max(.5, zoom - .25); resizeCanvas(); };
async function build() {
  log("Compilo…");
  const r = await api("/api/build", { project: P });
  if (r.log) log(r.log, r.ok ? "" : "bad");
  if (r.ok) { lastPrg = r.prg; lastSize = r.size; toast(`Compilato (${Math.round(r.size / 1024)} KB)`, "ok", 2500); }
  else { toast("La compilazione non è riuscita: dettagli nel Registro in basso.", "bad", 7000); $("#console").classList.remove("min"); }
  return r.ok;
}
$("#simBtn").onclick = (ev) => busy(ev.currentTarget, async () => {
  if (!lastPrg && !(await build())) return;
  const r = await api("/api/simulate", { prg: lastPrg, device: P.device || "venusq2" });
  toast(r.ok ? "Simulatore Garmin in apertura (la prima volta ci mette qualche secondo)" : r.log || r.error, r.ok ? "ok" : "bad");
});
$("#installBtn").onclick = (ev) => busy(ev.currentTarget, async () => {
  if (!hw.watch) { await refreshStatus(true); if (!hw.watch) return toast("Collega l'orologio al PC con il cavo USB, poi riprova.", "warn", 6000); }
  if (!lastPrg && !(await build())) return;
  if (!confirm(`Copiare ${lastPrg.split(/[\\/]/).pop()} sull'orologio collegato via USB?`)) return;
  const r = await api("/api/install", { prg: lastPrg });
  toast(r.ok ? "Copiato! Scollega il cavo: l'orologio lo installa. Poi tieni premuto il quadrante e sceglilo." : (r.log || r.error), r.ok ? "ok" : "bad", 9000);
});
$("#codeBtn").onclick = async () => {
  const r = await api("/api/generate", { project: P });
  if (r.error) return log(r.error, "bad");
  const tabs = $("#codeTabs"); tabs.textContent = "";
  const show = (f) => { $("#codeBody").textContent = r.files[f]; [...tabs.children].forEach((b) => b.classList.toggle("on", b.textContent === f.split("/").pop())); };
  for (const f of Object.keys(r.files)) tabs.append(h("button", { class: "small", onclick: () => show(f) }, f.split("/").pop()));
  show("source/StudioView.mc"); $("#codeDlg").showModal();
};
$("#clearLog").onclick = () => { $("#log").textContent = ""; };
$("#toggleLog").onclick = () => { const c = $("#console"); c.classList.toggle("min"); $("#toggleLog").textContent = c.classList.contains("min") ? "mostra ▴" : "nascondi ▾"; };
$("#helpBtn").onclick = () => { tab = "guide"; renderTabs(); renderTab(); };

document.addEventListener("keydown", (ev) => {
  if (ev.target.matches("input,textarea,select")) return;
  const e = selEl(), k = ev.key, c = ev.ctrlKey || ev.metaKey;
  if (c && k.toLowerCase() === "z") { ev.preventDefault(); doUndo(); }
  else if (c && k.toLowerCase() === "y") { ev.preventDefault(); doRedo(); }
  else if (c && k.toLowerCase() === "s") { ev.preventDefault(); save(false); }
  else if (c && k.toLowerCase() === "d") { ev.preventDefault(); duplicate(); }
  else if (e && (k === "Delete" || k === "Backspace")) { ev.preventDefault(); removeSel(); }
  else if (e && k.startsWith("Arrow") && !e.locked) {
    ev.preventDefault(); snapshot(); const d = ev.shiftKey ? 10 : 1;
    if (k === "ArrowLeft") e.x -= d; if (k === "ArrowRight") e.x += d; if (k === "ArrowUp") e.y -= d; if (k === "ArrowDown") e.y += d;
    changed(false); renderTab();
  } else if (k === "Escape") select(null);
});
window.addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });


// ---------- usability: segmented control, presets, status, drag & drop, guide ----------
function seg(obj, key, options) {
  return h("span", { class: "seg" }, options.map(([v, l]) => h("button", { class: String(obj[key] ?? options[0][0]) === String(v) ? "on" : "",
    onclick: () => { snapshot(); obj[key] = v; changed(); } }, l)));
}

const SCEN_PRESETS = {
  sedentary: { name: "Sedentario", color: "#E5484D", when: [{ var: "act.moveBar", op: ">=", value: 1 }] },
  lowbat: { name: "Batteria scarica", color: "#F5B84A", when: [{ var: "battery", op: "<=", value: 20 }] },
  night: { name: "Notte", color: "#6E56CF", mode: "any", when: [{ var: "time.hour", op: ">=", value: 23 }, { var: "time.hour", op: "<", value: 7 }] },
  goal: { name: "Obiettivo passi", color: "#4CC38A", when: [{ var: "act.steps", op: ">=", value: "act.stepGoal" }] },
  hr: { name: "Battito alto", color: "#FF6B6B", when: [{ var: "hr", op: ">=", value: 120 }] },
  notif: { name: "Notifiche", color: "#4C9AFF", when: [{ var: "notifications", op: ">", value: 0 }] },
  stress: { name: "Stress alto", color: "#E58E4D", when: [{ var: "stress", op: ">=", value: 75 }] },
  nophone: { name: "Telefono scollegato", color: "#8B8B8B", when: [{ var: "phone", op: "==", value: 0 }] },
  custom: { name: "Personalizzato", color: "#AAAAAA", when: [{ var: "battery", op: "<", value: 50 }] },
};
function addScenario(preset) {
  snapshot();
  let n = 1; while (P.scenarios.some((s) => s.id === "s" + n)) n++;
  P.scenarios.unshift(Object.assign({ id: "s" + n }, clone(preset)));
  toast(`Scenario “${preset.name}” aggiunto in cima (priorità più alta). Ora scegli quali elementi mostrare in quel caso.`, "ok", 6000);
  changed();
}

// one click = a ready-made, labelled data block; y is the first free spot from the middle down
const QUICK = [
  ["🕐", "Ora grande", () => [{ type: "text", name: "Ora", x: 0, y: 40, w: 320, h: 105, text: "{time.hour|02}:{time.min|02}", font: "numMedium", color: "#FFFFFF", justify: "center", show: "both" }]],
  ["📅", "Data", () => [{ type: "text", name: "Data", x: 0, y: 0, w: 320, h: 39, text: "{date.dow} {date.day} {date.month}", font: "xtiny", color: "#AAAAAA", justify: "center" }]],
  ["👣", "Passi", () => bar("Passi", "act.steps", "act.stepGoal", "{act.steps} / {act.stepGoal}", "#4CC38A")],
  ["❤", "Battito", () => [{ type: "text", name: "Battito", x: 40, y: 0, w: 240, h: 39, text: "BPM {hr}", font: "xtiny", color: "#FF6B6B", justify: "left" }]],
  ["🔋", "Batteria", () => bar("Batteria", "battery", 100, "{battery}%", "#4C9AFF")],
  ["⚡", "Body Battery", () => bar("Body Battery", "bodyBattery", 100, "{bodyBattery}", "#F5B84A")],
  ["🌡", "Stress", () => bar("Stress", "stress", 100, "{stress}", "#E58E4D")],
  ["🔥", "Calorie", () => [{ type: "text", name: "Calorie", x: 40, y: 0, w: 240, h: 39, text: "{act.calories} kcal", font: "xtiny", color: "#FFFFFF", justify: "left" }]],
  ["🔔", "Notifiche", () => [{ type: "text", name: "Notifiche", x: 40, y: 0, w: 240, h: 39, text: "Notifiche {notifications}", font: "xtiny", color: "#FFFFFF", justify: "left" }]],
  ["🏢", "Piani", () => [{ type: "text", name: "Piani", x: 40, y: 0, w: 240, h: 39, text: "Piani {act.floors}", font: "xtiny", color: "#FFFFFF", justify: "left" }]],
];
function bar(name, v, max, label, color) {
  return [{ type: "text", name: name + " testo", x: 40, y: 0, w: 240, h: 39, text: name + "  " + label, font: "xtiny", color: "#FFFFFF", justify: "left" },
    { type: "bar", name: name + " barra", x: 40, y: 38, w: 240, h: 8, var: v, max, segments: 0, color, bg: "#2A2A2A", warnAt: "", warnColor: "#E5484D", radius: 4 }];
}
function addQuick(make) {
  snapshot();
  const els = make(), top = Math.min(...els.map((e) => e.y)), bottom = Math.max(...els.map((e) => e.y + e.h));
  let y = 150;
  const busyAt = (yy) => P.elements.some((o) => !o.hidden && o.show !== "aod" && o.type !== "scanlines" && o.type !== "rect" && yy < +o.y + +o.h && yy + bottom - top > +o.y);
  if (els[0].y === 0 || els[0].name !== "Ora") { while (y < P.height - 40 && busyAt(y)) y += 10; if (y >= P.height - 40) y = 150; }
  for (const e of els) { Object.assign(e, { id: newId(), scenarios: [], show: e.show || "awake", blinkMs: 0 }); if (e.name !== "Ora") e.y = e.y - top + y; P.elements.push(e); }
  sel = els[0].id; changed();
  toast(`Aggiunto “${els[0].name}”. Trascinalo dove vuoi; il testo si cambia a destra.`, "ok", 3500);
}

const hw = { sdk: null, key: false, watch: null };
async function refreshStatus(force) {
  try { Object.assign(hw, await api("/api/status")); } catch (e) { hw.sdk = null; }
  const L = $("#lights"); L.textContent = "";
  const lt = (on, label, tip) => h("span", { class: "lt" + (on ? " on" : ""), title: tip }, h("i"), label);
  L.append(lt(hw.sdk, "SDK", hw.sdk ? "SDK Connect IQ trovato: " + hw.sdk : "SDK non trovato: vedi README.md, Requisiti"),
    lt(hw.key, "Chiave", hw.key ? "Chiave sviluppatore presente" : "Chiave sviluppatore mancante"),
    lt(hw.watch, hw.watch ? "Orologio" : "Orologio", hw.watch ? hw.watch + " collegato via USB" : "Nessun orologio collegato via USB"));
  $("#installBtn").title = hw.watch ? `Compila e copia su ${hw.watch}` : "Collega l'orologio via USB per installare";
}

// drag a GIF/PNG/Lottie anywhere: it becomes an animation element in the middle of the screen
async function importSpriteFile(f, opts = {}) {
  let cols = opts.cols, rows = opts.rows;
  if (!cols && !/\.json$/i.test(f.name)) {
    try { const bm = await createImageBitmap(f); const k = 48 / Math.max(bm.width, bm.height); cols = Math.max(1, Math.round(bm.width * k)); rows = Math.max(1, Math.round(bm.height * k)); }
    catch (e) { cols = 48; rows = 48; }
  }
  const b64 = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result.split(",")[1]); r.readAsDataURL(f); });
  const s = await api("/api/sprite", { b64, filename: f.name, cols: cols || 55, rows: rows || 37, palette: opts.palette || null });
  if (s.error) { toast("Non riesco a leggere il file: " + s.error, "bad"); return null; }
  let n = (opts.name || f.name.replace(/\..*$/, "")).toUpperCase().replace(/[^A-Z0-9_]/g, "_"); const base = n; let k = 2; while (P.sprites[n]) n = base + "_" + k++;
  snapshot(); P.sprites[n] = s;
  return n;
}
let dragDepth = 0;
window.addEventListener("dragenter", (e) => { if (e.dataTransfer.types.includes("Files")) { dragDepth++; document.body.classList.add("dragging"); } });
window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dragging"); } });
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", async (e) => {
  e.preventDefault(); dragDepth = 0; document.body.classList.remove("dragging");
  const f = [...e.dataTransfer.files].find((x) => /\.(gif|png|json)$/i.test(x.name));
  if (!f) return toast("Trascina una GIF, una PNG o un Lottie .json", "warn");
  toast(`Converto ${f.name}…`);
  const n = await importSpriteFile(f);
  if (!n) return;
  const s = P.sprites[n], scale = Math.max(1, Math.floor(200 / Math.max(s.cols, s.rows)));
  const el = { id: newId(), type: "sprite", name: n, x: Math.round((P.width - s.cols * scale) / 2), y: Math.round((P.height - s.rows * scale) / 2), w: s.cols * scale, h: s.rows * scale, anims: [n], scale, scenarios: [], show: "awake", blinkMs: 0 };
  P.elements.push(el); sel = el.id; changed();
  toast(`Animazione “${n}” creata: ${s.frames.length} frame, ${s.bytes} byte. Colori e scenari si cambiano a destra.`, "ok", 6000);
});

function tabGuide(b) {
  const sec = (title, open, ...body) => h("details", { open }, h("summary", {}, title), h("div", {}, ...body));
  const p = (...t) => h("p", {}, ...t);
  const k = (t) => h("kbd", {}, t);
  b.append(h("div", { class: "guide" },
    sec("Primi passi", true,
      p("1. A sinistra, ", h("b", {}, "Dati pronti"), " aggiunge con un clic ora, passi, battito, batteria… già impaginati."),
      p("2. Trascina gli elementi sullo schermo; le guide magenta ti aiutano ad allinearli."),
      p("3. Clicca un elemento: qui a destra, in ", h("b", {}, "Proprietà"), ", cambi testo, colori, font."),
      p("4. ", h("b", {}, "▶ Prova nel simulatore"), " lo apre nel simulatore Garmin; ", h("b", {}, "⌚ Installa"), " lo copia sull'orologio collegato via USB (poi scollega il cavo e sceglilo dalla lista quadranti).")),
    sec("Mostrare un dato (passi, meteo, Claude…)", false,
      p("Nel testo, ", h("code", {}, "{nome}"), " viene sostituito dal dato: ", h("code", {}, "Passi {act.steps}"), ". Il pulsante ", h("b", {}, "+ inserisci"), " lo scrive per te e l'anteprima nera mostra il risultato."),
      p("Dopo il nome puoi mettere un filtro: ", h("code", {}, "{time.min|02}"), " → 07; ", h("code", {}, "{web.claude.sr|countdown}"), " → 2h05."),
      p("Per una barra: elemento ", h("b", {}, "Barra"), ", scegli il dato e il massimo (anche un altro dato, es. act.stepGoal).")),
    sec("Cambiare o aggiungere un'animazione (GIF)", false,
      p("Il modo più rapido: ", h("b", {}, "trascina la GIF sulla finestra"), ". Diventa un'animazione al centro dello schermo."),
      p("Per sostituirne una esistente: seleziona l'elemento Animazione, togli quella vecchia (✕) e aggiungi la nuova. Con più animazioni nello stesso elemento, cambiano a ogni sguardo."),
      p("Funzionano meglio GIF in pixel art con sfondo trasparente. I colori si cambiano dopo, nella scheda ", h("b", {}, "Animazioni"), ".")),
    sec("Far cambiare il quadrante in una situazione", false,
      p("Scheda ", h("b", {}, "Scenari"), " › ", h("b", {}, "+ Aggiungi scenario"), ": Sedentario, Notte, Batteria scarica, Obiettivo passi, Battito alto…"),
      p("Poi seleziona un elemento e, in ", h("b", {}, "Quando si vede"), ", spunta gli scenari in cui deve comparire. Esempio: un'animazione “ferito” solo in Sedentario, quella normale solo in Normale."),
      p("Vince il primo scenario dall'alto con le condizioni vere. Per provarlo, clicca il suo nome sopra lo schermo, oppure muovi i cursori nella scheda ", h("b", {}, "Simulazione"), ".")),
    sec("Dati da internet (stile Clawdmeter)", false,
      p("Scheda ", h("b", {}, "Dati web"), ": un indirizzo https che l'orologio legge tramite il telefono ogni 5 minuti. ", h("b", {}, "▶ Prova adesso"), " ti mostra subito cosa arriva."),
      p("Ogni campo diventa un dato ", h("code", {}, "web.<id>.<campo>"), " da usare in testi, barre e scenari. Pronti: Clawdmeter (ntfy) e Meteo.")),
    sec("Animazioni e batteria", false,
      p("In ", h("b", {}, "Proprietà"), " (clic su uno spazio vuoto) scegli quando partono le animazioni:"),
      p("• ", h("b", {}, "a ogni sguardo"), ": ogni volta che alzi il polso;"), p("• ", h("b", {}, "solo al ritorno"), ": solo quando torni al quadrante da un'attività, un menu o un widget;"),
      p("• ", h("b", {}, "una volta"), " invece di ", h("b", {}, "in loop"), ": si ferma dopo un giro."),
      p("Risparmiano un po' di processore; lo schermo resta acceso lo stesso tempo, quindi il guadagno è modesto. Prova la differenza con 👁 Sguardo e ↩ Ritorno sopra lo schermo.")),
    sec("Schermo sempre acceso", false,
      p("Ogni elemento può valere da sveglio, nello schermo sempre acceso, o entrambi (", h("b", {}, "Quando si vede › Schermo"), "). Anteprima: ☾ Sempre acceso sopra lo schermo."),
      p("Garmin chiede di accendere al massimo circa il 10% dei pixel: la scheda ", h("b", {}, "Controlli"), " lo misura per ogni scenario.")),
    sec("Scorciatoie", false,
      p(k("Frecce"), " sposta di 1 px, con ", k("Maiusc"), " di 10 · ", k("Canc"), " elimina · ", k("Ctrl+D"), " duplica"),
      p(k("Ctrl+Z"), " annulla · ", k("Ctrl+Y"), " ripeti · ", k("Ctrl+S"), " salva · ", k("Esc"), " deseleziona · doppio clic su un livello lo rinomina")),
    sec("Problemi frequenti", false,
      p(h("b", {}, "Non trovo il quadrante sull'orologio"), ": dopo “Installa” scollega il cavo; l'installazione avviene allora. Poi tieni premuto il quadrante attuale e scorri."),
      p(h("b", {}, "Spia Orologio rossa"), ": collega il cavo USB e attendi qualche secondo."),
      p(h("b", {}, "Due quadranti si sostituiscono"), ": hanno lo stesso ID app. Proprietà del progetto › ID app › nuovo."),
      p(h("b", {}, "Dati web “--”"), ": il primo aggiornamento arriva entro 5 minuti; serve il telefono connesso.")),
  ));
}

// ---------- start ----------
(async () => {
  for (const [t, d] of Object.entries(TYPES)) $("#palette").append(h("button", { onclick: () => addElement(t), title: "Aggiungi " + d.label }, `${d.icon} ${d.label}`));
  for (const [ic, label, make] of QUICK) $("#quick").append(h("button", { onclick: () => addQuick(make), title: "Aggiungi " + label }, h("span", {}, ic), label));
  refreshStatus(); setInterval(refreshStatus, 10000);
  await Promise.all([document.fonts.load('40px "Roboto Condensed"'), document.fonts.load('40px "Yantramanav"')]).catch(() => {}); calibrateFonts();
  await loadList();
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("studio-autosave") || "null"); } catch (e) { saved = null; }
  if (saved && saved.P && confirm("Riprendo il lavoro non salvato dell'ultima sessione?")) { P = saved.P; fileName = saved.fileName; dirty = true; }
  else P = await api("/api/template/clawd");
  if (!P.appId) P.appId = crypto.randomUUID();
  afterLoad(); requestAnimationFrame(frame);
  let welcomed = false;
  try { welcomed = !!localStorage.getItem("studio-welcomed"); } catch (e) { welcomed = false; }
  if (!welcomed && !saved) {
    const dlg = $("#welcomeDlg");
    dlg.querySelectorAll("[data-start]").forEach((btn) => btn.onclick = async () => {
      const w = btn.dataset.start;
      try { localStorage.setItem("studio-welcomed", "1"); } catch (e) { /* only a convenience */ }
      dlg.close();
      if (w === "vuoto") { P = await api("/api/template/vuoto"); P.appId = crypto.randomUUID(); sim.vars = {}; afterLoad(); }
      if (w === "guide") { tab = "guide"; renderTabs(); renderTab(); }
    });
    dlg.showModal();
  }
  log("Studio pronto.");
})();
