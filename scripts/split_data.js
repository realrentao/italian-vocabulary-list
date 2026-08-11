/* Split the single 620KB vocab_data.js into a tiny meta index + one minified
   file per CEFR level. Per-level files are loaded lazily by app.js, which
   cuts initial payload ~6x (one level ≈100KB instead of 6000 words at once). */
const fs = require("fs");
const path = require("path");

global.window = {};
const code = fs.readFileSync("data/vocab_data.js", "utf8");
// The file is `window.VOCAB = {...};` — evaluate it into our fake window.
eval(code);
const V = global.window.VOCAB;
if (!V || !V.levels || !V.order) throw new Error("unexpected vocab_data.js shape");

const order = V.order;
const outDir = "data/levels";
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });

const meta = { order: order, levels: {} };
for (const lvl of order) {
  const obj = V.levels[lvl];
  const words = obj.words;
  meta.levels[lvl] = {
    title: obj.title,
    count: words.length,
    file: "data/levels/" + lvl + ".js",
  };
  const out = 'window.VOCAB_LEVELS["' + lvl + '"]=' + JSON.stringify(words) + ";\n";
  fs.writeFileSync(path.join(outDir, lvl + ".js"), out);
}

fs.writeFileSync("data/meta.js", "window.VOCAB_META=" + JSON.stringify(meta) + ";\n");

const counts = {};
let total = 0;
for (const lvl of order) {
  counts[lvl] = meta.levels[lvl].count;
  total += meta.levels[lvl].count;
}
const levelsBytes = order.reduce((s, l) => s + fs.statSync(path.join(outDir, l + ".js")).size, 0);
console.log("order        :", order.join(", "));
console.log("per-level    :", JSON.stringify(counts));
console.log("total words  :", total, "(expected 6000)");
console.log("meta.js      :", fs.statSync("data/meta.js").size, "bytes");
console.log("levels total :", levelsBytes, "bytes (", (levelsBytes / 1024).toFixed(0), "KB )");
console.log("largest level:", Math.max(...order.map(l => fs.statSync(path.join(outDir, l + ".js")).size)), "bytes (one level ≈ initial payload)");
