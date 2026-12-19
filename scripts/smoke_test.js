/* Minimal DOM shim to smoke-test app.js init path without a browser.
   Simulates lazy <script> injection (loads the level file synchronously) and
   falls back to non-chunked render (no IntersectionObserver) to exercise
   renderBrowse + buildRow across all 1000 rows of A1. */
const path = require("path");

function makeEl(tag) {
  const el = {
    tag, _children: [], innerHTML: "", textContent: "", className: "", value: "",
    style: {}, dataset: {}, disabled: false, onclick: null, onchange: null, oninput: null,
    classList: { _s: new Set(),
      add(c){this._s.add(c);}, remove(c){this._s.delete(c);},
      toggle(c,f){ if(f===undefined) f=!this._s.has(c); f?this._s.add(c):this._s.delete(c); return f; },
      contains(c){return this._s.has(c);} },
    appendChild(c){ if (c && c.tag === "fragment") { for (const cc of c._children) this._children.push(cc); return c; } this._children.push(c); return c; },
    insertAdjacentHTML(pos, html){ this.innerHTML += html; this._rows = (this._rows || 0) + (String(html).match(/class="word-row"/g) || []).length; },
    after(){}, remove(){}, focus(){},
    addEventListener(){}, removeEventListener(){},
    querySelector(){ return makeEl("stub"); },
    querySelectorAll(){ return []; },
  };
  return el;
}

const byId = {};
global.window = global;
global.document = {
  readyState: "complete",
  documentElement: { _a:{}, setAttribute(k,v){this._a[k]=v;}, getAttribute(k){return this._a[k];} },
  getElementById(id){ return byId[id] || (byId[id] = makeEl("#" + id)); },
  createElement(tag){ return makeEl(tag); },
  createDocumentFragment(){ return makeEl("fragment"); },
  querySelectorAll(){ return []; },
  addEventListener(){},
  head: { appendChild(el){
    if (el.src && el.src.endsWith(".js")) {
      try { require(path.resolve(el.src)); } catch(e){ console.error("load fail", el.src, e.message); }
      if (el.onload) el.onload();
    }
  } },
};
global.localStorage = { _m:{}, getItem(k){return this._m[k]||null;}, setItem(k,v){this._m[k]=v;} };
global.Audio = function(){ this.play = () => Promise.resolve(); };
// If USE_IO=1, simulate IntersectionObserver that fires immediately (chunked path).
if (process.env.USE_IO) {
  global.IntersectionObserver = class {
    constructor(cb){ this.cb = cb; }
    observe(el){ this.cb([{ isIntersecting: true, target: el }]); }
    unobserve(){}
  };
}

// load meta only; app.js initializes window.VOCAB_LEVELS and then lazy-loads
// each level file via injected <script> (simulated by head.appendChild below).
const ROOT = path.join(__dirname, "..");
require(path.join(ROOT, "data", "meta.js"));

try {
  require(path.join(ROOT, "js", "app.js"));
  const browse = byId["browseList"];
  const rows = browse ? (browse._rows || ((browse.innerHTML || "").match(/class="word-row"/g) || []).length || browse._children.length) : 0;
  console.log("init OK");
  console.log("browseList rows rendered:", rows);
  console.log("levelBar built children:", byId["levelBar"] ? byId["levelBar"]._children.length : 0);
  console.log("VOCAB_LEVELS loaded:", Object.keys(global.window.VOCAB_LEVELS).join(","));
  if (rows !== 1000) { console.error("EXPECTED 1000 rows for A1, got", rows); process.exit(1); }
  console.log("SMOKE TEST PASSED");
} catch (e) {
  console.error("RUNTIME ERROR:", e && e.stack || e);
  process.exit(1);
}
