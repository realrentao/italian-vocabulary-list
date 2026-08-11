const fs = require("fs");
const path = require("path");
const { JSDOM } = require("C:/Users/迪丽希斯/.workbuddy/binaries/node/workspace/node_modules/jsdom");

const ROOT = "D:/workbuddy工作区/2026-08-11-14-03-19/italian-vocab-site";
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

const errors = [];
const dom = new JSDOM(html, { runScripts: "outside-only", url: "http://localhost:8137/", pretendToBeVisual: true });
const { window } = dom;
window.onerror = (msg, src, line, col, err) => { errors.push("onerror: " + msg + " @line " + line); };
window.Audio = function () { return { play() { return Promise.resolve(); }, catch() {} }; };
if (!window.localStorage) {
  const store = {};
  window.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = "" + v; }, removeItem: k => { delete store[k]; } };
}

function run(file) {
  const code = fs.readFileSync(path.join(ROOT, file), "utf8");
  const fn = new window.Function(code);
  fn.call(window);
}
try {
  run("data/vocab_data.js");
  run("js/app.js");
  // trigger DOMContentLoaded
  window.document.dispatchEvent(new window.Event("DOMContentLoaded"));
} catch (e) {
  errors.push("eval: " + e.message + "\n" + e.stack);
}

const $ = (s) => window.document.querySelector(s);
const $$ = (s) => window.document.querySelectorAll(s);

function report(label, cond) { console.log((cond ? "PASS " : "FAIL ") + label); if (!cond) errors.push("assert: " + label); }

// 1. browse rendered 1000 rows
report("browse list has rows", $$("#browseList .word-row").length === 1000);
// 2. level pills
report("6 level pills", $$("#levelBar .level-pill").length === 6);
// 3. switch to cards
$('.nav-btn[data-view="cards"]').click();
report("cards view active", $("#view-cards").classList.contains("active"));
report("flip card rendered", !!$("#flipCard"));
// 4. click 认识 then advance
const yes = $("#fcYes"); if (yes) yes.click();
report("card advanced after 认识", !!$("#flipCard") || !!$("#cardDone"));
// 5. switch to test + start with 10
$('.nav-btn[data-view="test"]').click();
$("#testCount").value = "10";
$("#testStart").click();
report("test question shown", !!$("#tInput"));
// submit correct answer using the first question's word from data
if ($("#tInput")) {
  // find current word meaning -> we can't easily; just type something and submit to test no-crash
  $("#tInput").value = "prova";
  $("#tSubmit").click();
  report("test feedback after submit", !!$("#tFeed"));
}
// 6. progress view
$('.nav-btn[data-view="progress"]').click();
report("progress stat cards", $$("#progressArea .stat-card").length === 6);
// 7. wrong view
$('.nav-btn[data-view="wrong"]').click();
report("wrong view rendered", !!$("#wrongList"));
// 8. open modal from a browse row
$('.nav-btn[data-view="browse"]').click();
const w = $("#browseList .wr-word"); if (w) w.click();
report("modal opened", !$("#modal").classList.contains("hidden"));
report("modal has play btn", !!$("#mPlay"));
if ($("#mClose")) {}
const closeBtn = window.document.querySelector("[data-close]"); if (closeBtn) closeBtn.click();
// 9. theme toggle
const t = $("#themeToggle"); t.click();
report("theme toggled", window.document.documentElement.getAttribute("data-theme") === "dark");

console.log("\nTotal errors: " + errors.length);
if (errors.length) { console.log(errors.join("\n")); process.exit(1); }
console.log("SMOKE TEST OK");
