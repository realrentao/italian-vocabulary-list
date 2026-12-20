/* Italiano 6000 — vocabulary learning app
   Data is split per CEFR level: data/meta.js (tiny index) loads synchronously,
   each level's words load on demand (lazy) so the initial payload is ~one level
   instead of all 6000 words. Lists render in chunks via IntersectionObserver. */
(function () {
  "use strict";
  const META = window.VOCAB_META;
  const LEVELS = META.order;
  const LEVEL_DATA = (window.VOCAB_LEVELS = window.VOCAB_LEVELS || {});
  const loadedLevels = new Set();
  const loadingLevels = {};
  const DAY = 86400000;
  const LS_KEY = "itvocab_v1";

  /* ---------- lazy level loading ---------- */
  function levelWords(lvl) { return LEVEL_DATA[lvl] || []; }
  function titleOf(lvl) { return META.levels[lvl].title; }
  function countOf(lvl) { return META.levels[lvl].count; }

  function loadLevel(lvl, cb) {
    if (loadedLevels.has(lvl)) { cb && cb(); return; }
    if (loadingLevels[lvl]) { if (cb) loadingLevels[lvl].push(cb); return; }
    loadingLevels[lvl] = cb ? [cb] : [];
    const s = document.createElement("script");
    s.src = META.levels[lvl].file;
    s.async = true;
    const done = (ok) => {
      if (ok) loadedLevels.add(lvl);
      const cbs = loadingLevels[lvl];
      delete loadingLevels[lvl];
      (cbs || []).forEach(f => f && f());
    };
    s.onload = () => done(true);
    s.onerror = () => {
      // Network failure: do NOT mark the level as loaded (so a later tap can
      // retry), but still release waiting callbacks instead of deadlocking.
      try { s.remove(); } catch (e) {}
      done(false);
    };
    document.head.appendChild(s);
  }
  function loadAllLevels(cb) {
    const missing = LEVELS.filter(l => !loadedLevels.has(l));
    if (!missing.length) { cb && cb(); return; }
    let remaining = missing.length;
    const done = () => { if (--remaining === 0) cb && cb(); };
    missing.forEach(l => loadLevel(l, done));
  }
  function ensureLevel(lvl, fn) { if (loadedLevels.has(lvl)) fn(); else loadLevel(lvl, fn); }
  function ensureAllLevels(fn) { loadAllLevels(fn); }

  /* Background prefetch of the other levels: one at a time, only when the
     browser is idle, so it never competes with the first paint / first level.
     (Previously all 5 extra levels were requested in the same tick as init,
     which is ~5x the bytes and delayed A1 by seconds on a slow link.) */
  function schedulePrefetch() {
    // Respect data-saver / very slow connections: levels still load on demand
    // (search, wrong book, etc.) — we just don't spend their bytes speculatively.
    try {
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ""))) return;
    } catch (e) {}
    const idle = (fn) => {
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(fn, { timeout: 3000 });
      else setTimeout(() => fn({ timeRemaining: () => 50 }), 1200);
    };
    const queue = LEVELS.filter(l => l !== currentLevel);
    let i = 0;
    const step = () => {
      if (i >= queue.length) return;
      const lvl = queue[i++];
      if (loadedLevels.has(lvl)) { idle(step); return; }
      if (loadingLevels[lvl]) { loadingLevels[lvl].push(() => idle(step)); return; }
      loadLevel(lvl, () => {
        if (currentView === "progress") renderProgress();
        idle(step);
      });
    };
    idle(step);
  }

  /* ---------- state ---------- */
  function defaultEntry() {
    return { status: "new", reps: 0, intervalDays: 0, due: 0, lastReviewed: 0, wrongCount: 0, correctCount: 0, wrong: false };
  }
  function defaultState() {
    return { words: {}, settings: { theme: "light" } };
  }
  // Shared read-only entry for words never touched. Reading must NOT create
  // state: the old code materialised all 6000 words on every badge refresh,
  // which made localStorage ~740 KB and every save()/star click janky.
  const EMPTY_ENTRY = Object.freeze(defaultEntry());
  let stateDirtyAfterPrune = false;
  let state = loadState();
  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(LS_KEY));
      if (s && s.words) {
        // Drop meaningless default entries left behind by older builds.
        let pruned = 0;
        for (const k in s.words) {
          const e = s.words[k];
          if (!e || (e.status === "new" && !e.reps && !e.wrong && !e.wrongCount && !e.correctCount && !e.lastReviewed)) {
            delete s.words[k]; pruned++;
          }
        }
        if (pruned) stateDirtyAfterPrune = true;
        if (!s.settings) s.settings = { theme: "light" };
        return s;
      }
    } catch (e) {}
    return defaultState();
  }
  function save() { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {} }
  const key = (lvl, rank) => lvl + ":" + rank;
  function entry(lvl, rank) { return state.words[key(lvl, rank)] || EMPTY_ENTRY; }
  function ensureEntry(lvl, rank) {
    const k = key(lvl, rank);
    let e = state.words[k];
    if (!e) { e = defaultEntry(); state.words[k] = e; }
    return e;
  }
  function isDue(e) { return e.status !== "new" && e.due <= Date.now(); }

  /* Badge / level-bar stats computed from the (small) progress map only —
     no need to scan or load all 6000 words. */
  function computeStats() {
    const stats = {};
    for (const lvl of LEVELS) stats[lvl] = { known: 0, learning: 0, wrong: 0, due: 0 };
    const now = Date.now();
    let wrong = 0, due = 0;
    for (const k in state.words) {
      const e = state.words[k];
      if (!e) continue;
      const s = stats[k.slice(0, k.indexOf(":"))];
      if (!s) continue;
      if (e.status === "known") s.known++;
      else if (e.status === "learning") s.learning++;
      if (e.wrong) { s.wrong++; wrong++; }
      if (e.status !== "new" && e.due <= now) { s.due++; due++; }
    }
    return { stats, wrong, due };
  }

  /* SRS */
  function review(lvl, rank, correct) {
    const e = ensureEntry(lvl, rank);
    const now = Date.now();
    if (correct) {
      e.correctCount++; e.reps++; e.lastReviewed = now;
      e.status = e.reps >= 2 ? "known" : "learning";
      e.intervalDays = e.reps === 1 ? 1 : Math.min(e.intervalDays * 2, 30);
      e.due = now + e.intervalDays * DAY;
      e.wrong = false;
    } else {
      e.wrongCount++; e.reps = 0; e.intervalDays = 0; e.due = now;
      e.status = "learning"; e.lastReviewed = now; e.wrong = true;
    }
    save(); refreshBadges();
  }
  function markWrong(lvl, rank) { review(lvl, rank, false); }
  function markKnown(lvl, rank) { review(lvl, rank, true); }

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function norm(s) {
    return (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
  }
  function wrongList() {
    const out = [];
    for (const lvl of LEVELS)
      for (const w of levelWords(lvl))
        if (entry(lvl, w.rank).wrong) out.push({ lvl, w });
    return out;
  }
  /* ---------- audio ---------- */
  // Reuse one <audio> element for playback and allow preloading the next
  // word's clip (used by flashcards / spelling test) so the first play is instant.
  let currentAudio = null;
  let nextAudio = null; // { url, el }
  function play(url) {
    if (!url) return;
    try {
      let a;
      if (nextAudio && nextAudio.url === url) { a = nextAudio.el; nextAudio = null; }
      else { a = new Audio(); a.src = url; }
      if (currentAudio && currentAudio !== a) { try { currentAudio.pause(); } catch (e) {} }
      currentAudio = a;
      try { a.currentTime = 0; } catch (e) {}
      const p = a.play();
      if (p && p.catch) p.catch(() => {});
    } catch (e) {}
  }
  function preloadAudio(url) {
    if (!url || (nextAudio && nextAudio.url === url)) return;
    try {
      const a = new Audio();
      a.preload = "auto";
      a.src = url;
      nextAudio = { url: url, el: a };
    } catch (e) {}
  }

  /* ---------- toast ---------- */
  let toastTimer;
  function toast(msg) {
    const t = document.getElementById("toast");
    t.textContent = msg; t.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), 1600);
  }

  /* ---------- nav state ---------- */
  let currentLevel = LEVELS[0];
  let currentView = "browse";
  let browseFilter = "all";
  let browseQuery = "";

  /* ---------- build static nav ---------- */
  function buildLevelBar(preStats) {
    const bar = document.getElementById("levelBar");
    const stats = preStats || computeStats().stats;
    bar.innerHTML = "";
    for (const lvl of LEVELS) {
      const b = document.createElement("button");
      b.className = "level-pill" + (lvl === currentLevel ? " active" : "");
      const total = countOf(lvl);
      b.innerHTML = esc(lvl) + '<span class="lp-count">' + ((stats[lvl] && stats[lvl].known) || 0) + "/" + total + "</span>";
      b.onclick = () => { setLevel(lvl); };
      bar.appendChild(b);
    }
  }
  function updateLevelBar(stats) {
    const bar = document.getElementById("levelBar");
    if (!bar || !bar.children || bar.children.length !== LEVELS.length) { buildLevelBar(stats); return; }
    for (let i = 0; i < LEVELS.length; i++) {
      const lvl = LEVELS[i], b = bar.children[i];
      b.classList.toggle("active", lvl === currentLevel);
      const cnt = b.querySelector(".lp-count");
      if (cnt) cnt.textContent = ((stats[lvl] && stats[lvl].known) || 0) + "/" + countOf(lvl);
    }
  }
  function buildLevelSelect() {
    const sel = document.getElementById("levelSelect");
    sel.innerHTML = "";
    for (const lvl of LEVELS) {
      const o = document.createElement("option");
      o.value = lvl; o.textContent = lvl + " · " + titleOf(lvl).split("（")[0].replace("意大利语高频词汇 · ", "");
      sel.appendChild(o);
    }
    sel.value = currentLevel;
    sel.onchange = () => setLevel(sel.value);
  }
  function setLevel(lvl) {
    currentLevel = lvl;
    const sel = document.getElementById("levelSelect");
    if (sel && sel.value !== lvl) sel.value = lvl;
    updateLevelBar(computeStats().stats);
    if (currentView === "browse") ensureLevel(currentLevel, renderBrowse);
    if (currentView === "cards") ensureLevel(currentLevel, _renderCardsFromScope);
  }

  function refreshBadges() {
    const st = computeStats();
    document.getElementById("wrongBadge").textContent = st.wrong;
    const bell = document.getElementById("reviewBell");
    const rc = st.due;
    document.getElementById("reviewCount").textContent = rc;
    bell.classList.toggle("hidden", rc === 0);
    updateLevelBar(st.stats);
  }

  /* ---------- view switching ---------- */
  function switchView(v) {
    currentView = v;
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.view === v));
    document.querySelectorAll(".view").forEach(s => s.classList.toggle("active", s.id === "view-" + v));
    if (v !== "test") releaseKeyboardState();
    if (v === "browse") ensureLevel(currentLevel, renderBrowse);
    else if (v === "cards") { document.getElementById("cardDone").classList.add("hidden"); ensureLevel(currentLevel, _renderCardsFromScope); }
    else if (v === "test") renderTest();
    else if (v === "wrong") ensureAllLevels(renderWrong);
    else if (v === "progress") renderProgress();
  }

  /* ---------- chunked list rendering ---------- */
  // Rows are rendered as HTML strings (one parse per chunk) and clicks are
  // handled by a single delegated listener per list, instead of creating 80+
  // DOM nodes with individual listeners on every render / star toggle.
  const CHUNK = 60;
  const listState = { items: [], chunk: 0, container: null, html: null, sentinelId: "listSentinel", chunked: true };
  let listObserver = null;
  function removeSentinel() {
    const s = document.getElementById(listState.sentinelId);
    if (s) { if (listObserver) listObserver.unobserve(s); s.remove(); }
  }
  function setupSentinel() {
    removeSentinel();
    if (listState.chunk * CHUNK >= listState.items.length) return;
    const c = document.getElementById(listState.container);
    const s = document.createElement("div");
    s.id = listState.sentinelId; s.className = "sentinel";
    c.after(s);
    if (!listObserver) listObserver = new IntersectionObserver(es => {
      es.forEach(e => { if (e.isIntersecting) { removeSentinel(); appendChunk(); } });
    });
    listObserver.observe(s);
  }
  function appendChunk() {
    const c = document.getElementById(listState.container);
    if (!c || !listState.html) return;
    const start = listState.chunk * CHUNK;
    const slice = listState.items.slice(start, start + CHUNK);
    let html = "";
    for (const it of slice) html += listState.html(it);
    c.insertAdjacentHTML("beforeend", html);
    listState.chunk++;
    setupSentinel();
  }
  function renderList(containerId, items, htmlFn, emptyEl, emptyMsg, chunked) {
    listState.items = items; listState.chunk = 0; listState.container = containerId; listState.html = htmlFn;
    listState.chunked = chunked !== false && "IntersectionObserver" in window;
    const c = document.getElementById(containerId);
    c.innerHTML = "";
    if (!items.length) { emptyEl.classList.remove("hidden"); emptyEl.textContent = emptyMsg; removeSentinel(); return; }
    emptyEl.classList.add("hidden");
    if (listState.chunked) appendChunk();
    else {
      let html = "";
      for (const it of items) html += htmlFn(it);
      c.innerHTML = html;
      removeSentinel();
    }
  }

  /* ---------- shared row builder ---------- */
  const STATUS_LABEL = { new: "未学", learning: "学习中", known: "已掌握" };
  function buildRowHtml(it) {
    const lvl = it.lvl, w = it.w, e = it.e;
    const chip = (!it.wrongView && it.showChip) ? '<span class="lvl-chip lvl-' + lvl + '">' + esc(lvl) + "</span>" : "";
    const head =
      '<div class="word-row" data-lvl="' + lvl + '" data-rank="' + w.rank + '">' +
        chip +
        '<div class="wr-rank">#' + w.rank + "</div>" +
        '<div class="wr-word" data-act="open">' + esc(w.word) + "</div>" +
        '<div class="wr-pos">' + esc(w.pos) + "</div>" +
        '<div class="wr-meaning">' + esc(w.meaning) + "</div>" +
        '<div class="wr-notes" title="' + esc(w.notes) + '">' + esc(w.notes) + "</div>" +
        '<div class="wr-actions">';
    const tail = "</div></div>";
    if (it.wrongView) {
      return head +
        '<span class="status-chip status-learning">错 ' + e.wrongCount + " 次</span>" +
        '<button class="play-btn" data-act="play" title="播放">▶</button>' +
        '<button class="mini-btn on" data-act="unwrong" title="移出错题本">✓</button>' +
        tail;
    }
    const label = STATUS_LABEL[e.status] || "未学";
    return head +
      '<span class="status-chip status-' + e.status + '">' + label + "</span>" +
      '<button class="mini-btn ' + (e.wrong ? "on" : "") + '" data-act="wrong" title="错题">★</button>' +
      '<button class="play-btn" data-act="play" title="播放发音">▶</button>' +
      tail;
  }
  function findWord(lvl, rank) {
    const ws = levelWords(lvl);
    for (let i = 0; i < ws.length; i++) if (ws[i].rank === rank) return ws[i];
    return null;
  }
  function onListClick(ev) {
    let t = ev.target;
    if (t && t.nodeType === 3) t = t.parentElement;
    if (!t || !t.closest) return;
    const actEl = t.closest("[data-act]");
    if (!actEl) return;
    const row = actEl.closest(".word-row");
    if (!row) return;
    const lvl = row.getAttribute("data-lvl");
    const rank = parseInt(row.getAttribute("data-rank"), 10);
    const act = actEl.getAttribute("data-act");
    if (act === "open") { openModal(lvl, rank); return; }
    const w = findWord(lvl, rank);
    if (!w) return;
    if (act === "play") { ev.stopPropagation(); play(w.audio); return; }
    if (act === "wrong") {
      const en = ensureEntry(lvl, rank);
      en.wrong = !en.wrong; if (en.wrong) en.status = "learning";
      save();
      actEl.classList.toggle("on", en.wrong);
      const sc = row.querySelector(".status-chip");
      if (sc) {
        sc.className = "status-chip status-" + en.status;
        sc.textContent = STATUS_LABEL[en.status] || "未学";
      }
      refreshBadges();
      return;
    }
    if (act === "unwrong") {
      const en = ensureEntry(lvl, rank);
      en.wrong = false; save(); refreshBadges(); renderWrong();
    }
  }

  /* ---------- browse ---------- */
  function renderBrowse() {
    const titleEl = document.getElementById("browseTitle");
    const list = document.getElementById("browseList");
    const empty = document.getElementById("browseEmpty");
    const q = browseQuery.trim().toLowerCase();
    let items;
    if (q) {
      titleEl.textContent = "全局搜索：" + browseQuery.trim();
      items = [];
      for (const lvl of LEVELS) {
        for (const w of levelWords(lvl)) {
          const e = entry(lvl, w.rank);
          if (browseFilter === "new" && e.status !== "new") continue;
          if (browseFilter === "learning" && e.status !== "learning") continue;
          if (browseFilter === "known" && e.status !== "known") continue;
          if (browseFilter === "wrong" && !e.wrong) continue;
          const hay = (w.word + " " + w.meaning + " " + w.notes).toLowerCase();
          if (!hay.includes(q)) continue;
          items.push({ lvl, w, e, showChip: true });
        }
      }
    } else {
      titleEl.textContent = titleOf(currentLevel);
      items = levelWords(currentLevel).map(w => ({ lvl: currentLevel, w, e: entry(currentLevel, w.rank), showChip: false }))
        .filter(it => {
          if (browseFilter === "new" && it.e.status !== "new") return false;
          if (browseFilter === "learning" && it.e.status !== "learning") return false;
          if (browseFilter === "known" && it.e.status !== "known") return false;
          if (browseFilter === "wrong" && !it.e.wrong) return false;
          return true;
        });
    }
    renderList("browseList", items, buildRowHtml, empty, q ? "没有匹配的单词。" : "这个等级还没有单词。", true);
  }

  /* ---------- modal ---------- */
  let modalCtx = null;
  function openModal(lvl, rank) {
    const words = levelWords(lvl);
    if (!words.length) { ensureLevel(lvl, () => openModal(lvl, rank)); return; }
    const idx = words.findIndex(w => w.rank === rank);
    if (idx < 0) return;
    modalCtx = { lvl, idx };
    renderModal();
    document.getElementById("modal").classList.remove("hidden");
    document.body.classList.add("modal-open");
  }
  function renderModal() {
    const { lvl, idx } = modalCtx;
    const w = levelWords(lvl)[idx];
    const e = entry(lvl, w.rank);
    const exHtml = (w.examples || []).map(x =>
      '<div class="fc-ex"><span class="it">' + esc(x.it) + '</span><span class="zh">' + esc(x.zh) + "</span></div>"
    ).join("");
    const c = document.getElementById("modalContent");
    c.innerHTML =
      '<div class="m-word">' + esc(w.word) + "</div>" +
      '<div class="m-pos">' + esc(w.pos) + " · #" + w.rank + "</div>" +
      '<div class="m-meaning">' + esc(w.meaning) + "</div>" +
      (exHtml ? '<div class="m-section-title">例句</div><div class="m-examples">' + exHtml + "</div>" : "") +
      '<div class="m-section-title">说明 / 搭配</div><div class="m-notes">' + esc(w.notes) + "</div>" +
      '<div class="m-actions">' +
        '<button class="btn primary" id="mPlay">▶ 播放单词</button>' +
        '<button class="btn ' + (e.wrong ? "danger" : "ghost") + '" id="mStar">★ ' + (e.wrong ? "移出错题本" : "加入错题本") + "</button>" +
        '<button class="btn ghost" id="mKnown">✓ 标为已掌握</button>' +
      "</div>" +
      '<div class="m-nav">' +
        '<button class="btn ghost" id="mPrev">← 上一个</button>' +
        '<button class="btn ghost" id="mNext">下一个 →</button>' +
      "</div>";
    c.querySelector("#mPlay").onclick = () => play(w.audio);
    c.querySelector("#mStar").onclick = () => { const en = ensureEntry(lvl, w.rank); en.wrong = !en.wrong; if (en.wrong) en.status = "learning"; save(); refreshBadges(); renderModal(); };
    c.querySelector("#mKnown").onclick = () => { markKnown(lvl, w.rank); toast("已标记为掌握"); refreshBadges(); renderModal(); };
    c.querySelector("#mPrev").onclick = () => { if (modalCtx.idx > 0) { modalCtx.idx--; renderModal(); } };
    c.querySelector("#mNext").onclick = () => { if (modalCtx.idx < levelWords(lvl).length - 1) { modalCtx.idx++; renderModal(); } };
  }
  function closeModal() {
    document.getElementById("modal").classList.add("hidden");
    document.body.classList.remove("modal-open");
  }

  /* ---------- flashcards ---------- */
  let cardQueue = [], cardIndex = 0, cardSessionStats = { know: 0, dont: 0 };
  function buildQueue(scope, lvl) {
    let arr;
    if (scope === "wrong") {
      arr = wrongList().map(o => ({ lvl: o.lvl, rank: o.w.rank }));
    } else {
      arr = levelWords(lvl).map(w => ({ lvl, rank: w.rank }));
      if (scope === "due") arr = arr.filter(o => isDue(entry(o.lvl, o.rank)));
      if (scope === "new") arr = arr.filter(o => entry(o.lvl, o.rank).status === "new");
    }
    return arr;
  }
  function renderCardsFromScope() {
    const scope = document.getElementById("cardScope").value;
    if (scope === "wrong") ensureAllLevels(_renderCardsFromScope);
    else ensureLevel(currentLevel, _renderCardsFromScope);
  }
  function _renderCardsFromScope() {
    const scope = document.getElementById("cardScope").value;
    cardQueue = buildQueue(scope, currentLevel);
    cardIndex = 0; cardSessionStats = { know: 0, dont: 0 };
    renderCard();
  }
  function renderCard() {
    const area = document.getElementById("cardArea");
    const done = document.getElementById("cardDone");
    if (!cardQueue.length) {
      area.innerHTML = '<div class="empty">该范围暂无单词。</div>';
      done.classList.add("hidden");
      return;
    }
    done.classList.add("hidden");
    if (cardIndex >= cardQueue.length) {
      area.innerHTML = "";
      done.classList.remove("hidden");
      done.querySelector("#cardDoneStats").textContent =
        "本轮 " + cardQueue.length + " 词 · 认识 " + cardSessionStats.know + " · 不会 " + cardSessionStats.dont;
      return;
    }
    const { lvl, rank } = cardQueue[cardIndex];
    const w = levelWords(lvl).find(x => x.rank === rank);
    const exHtml = (w.examples || []).map(x =>
      '<div class="fc-ex"><span class="it">' + esc(x.it) + '</span><span class="zh">' + esc(x.zh) + "</span></div>"
    ).join("");
    area.innerHTML =
      '<div class="card-counter">' + (cardIndex + 1) + " / " + cardQueue.length + "</div>" +
      '<div class="flip-card" id="flipCard"><div class="flip-inner">' +
        '<div class="flip-face front"><div class="fc-word">' + esc(w.word) + '</div><div class="fc-pos">' + esc(w.pos) + "</div>" +
          '<div class="fc-front-btns"><button class="play-btn" id="fcPlay">▶</button></div>' +
          '<div class="fc-hint">点击卡片翻面看释义</div></div>' +
        '<div class="flip-face back"><div class="m-meaning">' + esc(w.meaning) + "</div>" +
          (exHtml ? '<div class="fc-examples">' + exHtml + "</div>" : "") +
          '<div class="fc-notes">说明/搭配：' + esc(w.notes) + "</div></div>" +
      "</div></div>" +
      '<div class="card-controls">' +
        '<button class="btn btn-dontknow" id="fcNo">✗ 不会</button>' +
        '<button class="btn btn-know" id="fcYes">✓ 认识</button>' +
      "</div>";
    const card = area.querySelector("#flipCard");
    card.onclick = (e) => { if (e.target.id === "fcPlay") return; card.classList.toggle("flipped"); };
    area.querySelector("#fcPlay").onclick = (e) => { e.stopPropagation(); play(w.audio); };
    area.querySelector("#fcYes").onclick = () => { review(lvl, rank, true); cardSessionStats.know++; cardIndex++; renderCard(); };
    area.querySelector("#fcNo").onclick = () => { review(lvl, rank, false); cardSessionStats.dont++; cardIndex++; renderCard(); };
    // warm the browser cache for the next card's pronunciation
    const nxt = cardQueue[cardIndex + 1];
    if (nxt) { const nw = levelWords(nxt.lvl).find(x => x.rank === nxt.rank); if (nw) preloadAudio(nw.audio); }
  }

  /* ---------- spelling test ---------- */
  let testQueue = [], testIndex = 0, testScore = 0, testTotal = 0, testOver = false;
  let testTimer = 0, testLocked = false, testRound = 0;
  function cancelTestTimer() { if (testTimer) { clearTimeout(testTimer); testTimer = 0; } }
  function renderTest() {
    cancelTestTimer(); testRound++;
    testLocked = false; testIndex = 0; testScore = 0; testTotal = 0;
    testCurW = null; testCurLvl = null;
    const area = document.getElementById("testArea");
    area.dataset.testUi = "0";
    area.innerHTML =
      '<div class="test-progress">选择范围与题量后点击「开始测试」。测试将播放发音并给出中文释义，请输入对应的意大利语单词。</div>';
    testOver = true; testQueue = [];
  }
  function startTest() {
    const scope = document.getElementById("testScope").value;
    const count = parseInt(document.getElementById("testCount").value, 10);
    const go = () => {
      let arr;
      if (scope === "wrong") arr = wrongList().map(o => ({ lvl: o.lvl, rank: o.w.rank }));
      else {
        arr = levelWords(currentLevel).map(w => ({ lvl: currentLevel, rank: w.rank }));
        if (scope === "due") arr = arr.filter(o => isDue(entry(o.lvl, o.rank)));
      }
      for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
      testQueue = arr.slice(0, Math.min(count, arr.length));
      cancelTestTimer(); testRound++;
      testLocked = false;
      if (!testQueue.length) {
        const area = document.getElementById("testArea");
        area.dataset.testUi = "0";
        area.innerHTML = '<div class="empty">该范围没有可测试的单词。</div>';
        return;
      }
      testIndex = 0; testScore = 0; testTotal = testQueue.length; testOver = false;
      renderTestQuestion();
    };
    if (scope === "wrong") ensureAllLevels(go); else ensureLevel(currentLevel, go);
  }
  /* 拼写测试的题卡只创建一次，换题时只更新文字和状态，不销毁输入框。
     iOS Safari 里删除正在聚焦的 <input> 会收起键盘、视口高度回弹，
     脚本再 focus() 又弹不出来，于是每换一题就闪一下。保持同一个输入框
     一直聚焦，键盘不收起，页面就不会抖。 */
  let testCurW = null, testCurLvl = null;
  function buildTestUi(area) {
    area.dataset.testUi = "1";
    area.innerHTML =
      '<div class="test-progress" id="tProgress"></div>' +
      '<div class="test-q" id="tCard">' +
        '<div class="q-head"><div class="q-meaning" id="tMeaning"></div>' +
        '<button class="play-btn" id="tPlay" title="播放发音">▶</button></div>' +
        '<input class="test-input" id="tInput" placeholder="输入意大利语单词…" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" />' +
        '<div class="test-feedback" id="tFeed"></div>' +
        '<div style="margin-top:12px;display:flex;gap:10px">' +
          '<button class="btn primary" id="tSubmit">提交</button>' +
          '<button class="btn ghost" id="tSkip">跳过</button>' +
        '</div></div>';
    const input = document.getElementById("tInput");
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); if (testCurW) submitTest(testCurW, testCurLvl); }
    });
    input.addEventListener("focus", () => onTestInputFocus());
    // 点「提交 / 跳过」不让按钮抢走焦点：失焦会触发键盘收起，iOS 上再聚焦就弹不回来
    ["tSubmit", "tSkip"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("mousedown", (e) => e.preventDefault());
    });
  }
  function renderTestQuestion() {
    const area = document.getElementById("testArea");
    cancelTestTimer(); testLocked = false;
    if (testIndex >= testQueue.length) { renderTestResult(); return; }
    const { lvl, rank } = testQueue[testIndex];
    const w = levelWords(lvl).find(x => x.rank === rank);
    if (!w) { testIndex++; renderTestQuestion(); return; }
    const reuse = area.dataset.testUi === "1" && !!document.getElementById("tInput");
    if (!reuse) buildTestUi(area);
    testCurW = w; testCurLvl = lvl;
    document.getElementById("tProgress").textContent =
      "第 " + (testIndex + 1) + " / " + testTotal + " 题　得分：" + testScore + " / " + testIndex;
    document.getElementById("tMeaning").textContent = w.meaning;
    const input = document.getElementById("tInput");
    const feed = document.getElementById("tFeed");
    feed.textContent = ""; feed.className = "test-feedback";
    input.value = ""; input.readOnly = false; input.disabled = false;
    input.classList.remove("locked");
    const btn = document.getElementById("tSubmit"); if (btn) btn.disabled = false;
    const skip = document.getElementById("tSkip"); if (skip) skip.disabled = false;
    document.getElementById("tPlay").onclick = () => play(w.audio);
    if (btn) btn.onclick = () => submitTest(w, lvl);
    if (skip) skip.onclick = () => { if (testLocked) return; testIndex++; renderTestQuestion(); };
    if (!reuse || document.activeElement !== input) {
      try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    }
    if (!reuse) scheduleFit(0);
    play(w.audio);
    // preload the next question audio while the user is typing
    const nq = testQueue[testIndex + 1];
    if (nq) { const nw = levelWords(nq.lvl).find(x => x.rank === nq.rank); if (nw) preloadAudio(nw.audio); }
  }
  function submitTest(w, lvl) {
    if (testLocked) return;
    const input = document.getElementById("tInput");
    const feed = document.getElementById("tFeed");
    if (!input || !feed) return;
    const val = input.value.trim();
    if (!val) { feed.textContent = "请输入单词"; feed.className = "test-feedback no"; return; }
    // Use the question own level (wrong-list tests can mix A1-C2 words;
    // the old code recorded them under currentLevel instead).
    const wordLevel = lvl || currentLevel;
    const correct = norm(val) === norm(w.word);
    testLocked = true;
    if (correct) {
      testScore++; review(wordLevel, w.rank, true);
      feed.innerHTML = '<span class="ok">✓ 正确！</span>'; feed.className = "test-feedback ok";
    } else {
      review(wordLevel, w.rank, false);
      feed.innerHTML = '<span class="no">✗ 正确写法：</span> <span class="correct">' + esc(w.word) + "</span>　（" + esc(w.pos) + "）";
      feed.className = "test-feedback no";
    }
    const btn = document.getElementById("tSubmit"); if (btn) btn.disabled = true;
    const skip = document.getElementById("tSkip"); if (skip) skip.disabled = true;
    // 只读而不是 disabled：禁用的输入框会被浏览器强制失焦，iOS 上键盘随即收起再弹出，造成闪屏
    input.readOnly = true;
    input.classList.add("locked");
    refreshBadges();
    const round = testRound;
    cancelTestTimer();
    testTimer = setTimeout(() => {
      testTimer = 0; testLocked = false;
      if (round !== testRound) return; // stale timer from an old test round
      testIndex++;
      if (currentView === "test") renderTestQuestion();
      else { testQueue = []; testOver = true; }
    }, 1100);
  }
  function renderTestResult() {
    const area = document.getElementById("testArea");
    testCurW = null; testCurLvl = null;
    area.dataset.testUi = "0";
    const pct = testTotal ? Math.round((testScore / testTotal) * 100) : 0;
    area.innerHTML =
      '<div class="test-result"><div class="score">' + testScore + " / " + testTotal + "</div>" +
      "<p>正确率 " + pct + "%　" + (pct >= 80 ? "太棒了！👏" : pct >= 50 ? "不错，继续加油！" : "多复习几遍会更好 💪") + "</p>" +
      '<div style="display:flex;gap:10px;justify-content:center;margin-top:14px">' +
        '<button class="btn primary" id="tAgain">再来一次</button>' +
        '<button class="btn ghost" id="tWrong" ' + (computeStats().wrong ? "" : "disabled") + '>复习错题</button>' +
      "</div></div>";
    area.querySelector("#tAgain").onclick = () => startTest();
    const tw = area.querySelector("#tWrong");
    if (tw) tw.onclick = () => startWrongReview();
  }

  /* ---------- wrong list view ---------- */
  function renderWrong() {
    const list = document.getElementById("wrongList");
    const empty = document.getElementById("wrongEmpty");
    const items = wrongList().map(o => ({ lvl: o.lvl, w: o.w, e: entry(o.lvl, o.w.rank), wrongView: true }));
    renderList("wrongList", items, buildRowHtml, empty, "错题本是空的。测试或卡片中答错的词会自动收集到这里。", true);
  }

  /* ---------- progress ---------- */
  // Computed from META counts + the small progress map, so opening this view
  // does not have to download all six level files first.
  function renderProgress() {
    const area = document.getElementById("progressArea");
    const st = computeStats();
    let total = 0, known = 0, learning = 0;
    for (const lvl of LEVELS) {
      total += countOf(lvl);
      known += st.stats[lvl].known;
      learning += st.stats[lvl].learning;
    }
    const neu = Math.max(total - known - learning, 0);
    const pct = (x) => total ? Math.round((x / total) * 100) : 0;
    let html =
      '<div class="stat-grid">' +
        stat(total, "总词量") + stat(known, "已掌握") + stat(learning, "学习中") +
        stat(neu, "未学习") + stat(st.wrong, "错题数") + stat(st.due, "待复习") +
      "</div>" +
      '<h3 style="margin:18px 0 10px">各等级进度</h3>';
    for (const lvl of LEVELS) {
      const lt = countOf(lvl);
      const lk = st.stats[lvl].known, ll = st.stats[lvl].learning;
      const prog = lt ? Math.round((lk / lt) * 100) : 0;
      html +=
        '<div class="level-prog"><div class="lp-top"><strong>' + esc(lvl) + "</strong>" +
        "<span>已掌握 " + lk + " · 学习中 " + ll + " / " + lt + "（" + prog + "%）</span></div>" +
        '<div class="bar"><span style="width:' + prog + '%"></span></div></div>';
    }
    area.innerHTML = html;
  }
  function stat(v, l) { return '<div class="stat-card"><div class="v">' + v + '</div><div class="l">' + l + "</div></div>"; }

  /* ---------- wrong review session (global) ---------- */
  function startWrongReview() {
    ensureAllLevels(() => {
      const items = wrongList();
      if (!items.length) { toast("错题本是空的"); return; }
      cardQueue = items.map(o => ({ lvl: o.lvl, rank: o.w.rank }));
      cardIndex = 0; cardSessionStats = { know: 0, dont: 0 };
      switchView("cards");
      document.getElementById("cardScope").value = "wrong";
      _renderCardsFromScope();
    });
  }

  /* ---------- wire up ---------- */
  /* ---------- 手机键盘避让（拼写测试） ----------
     安卓 Chrome：键盘弹出时 visualViewport 变矮，页面可滚动；
     iOS Safari：键盘弹出时视口高度会连续 resize，且会自动滚动/平移 visualViewport。
     所以在 iOS 上不能监听 vv.scroll 并频繁 scrollBy（会和系统自己互相打架 → 闪屏），
     只在整个动画停稳后做一次状态切换 + 至多一次纠偏，并保持输入框不被重建。 */
  let kbBaseHeight = 0;
  let kbOpen = false;
  let kbSettleTimer = 0;
  let kbLastAdjust = 0;
  let kbAdjustCount = 0;
  function isIOS() {
    const ua = navigator.userAgent || "";
    return /iP(hone|ad|od)/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }
  function vvMetrics() {
    const vv = window.visualViewport;
    return vv ? { h: vv.height, top: vv.offsetTop } : { h: window.innerHeight, top: 0 };
  }
  function isTestInputFocused() {
    const a = document.activeElement;
    return !!(a && a.id === "tInput");
  }
  function setKbVar(px) {
    const de = document.documentElement;
    if (de && de.style && de.style.setProperty) de.style.setProperty("--kb-h", px + "px");
  }
  function applyKbState(open, kbH) {
    const h = open ? Math.round(Math.min(Math.max(kbH, 0), window.innerHeight * 0.62)) : 0;
    if (open === kbOpen) { if (open) setKbVar(h); return; }
    kbOpen = open;
    setKbVar(h);
    if (document.body && document.body.classList) document.body.classList.toggle("kb-open", open);
  }
  function releaseKeyboardState() {
    clearTimeout(kbSettleTimer); kbSettleTimer = 0;
    const body = document.body;
    const hasClass = !!(body && body.classList && body.classList.contains("kb-open"));
    if (kbOpen || hasClass) {
      kbOpen = false;
      setKbVar(0);
      if (hasClass) body.classList.remove("kb-open");
    }
  }
  function keepTestInputVisible(force) {
    const input = document.getElementById("tInput");
    if (!input || document.activeElement !== input) return false;
    const m = vvMetrics();
    if (m.h <= 0) return false;
    const margin = 16;
    const r = input.getBoundingClientRect();
    // 已经完整落在可视区就什么都不做——宁可少滚，也不要和 iOS 的自动滚动较劲
    if (r.top >= m.top + margin && r.bottom <= m.top + m.h - margin) return false;
    const now = Date.now();
    if (!force && now - kbLastAdjust < 400) return false;
    if (kbAdjustCount >= 4) return false;
    const card = input.closest(".test-q") || input;
    const cr = card.getBoundingClientRect();
    const fitH = Math.min(cr.height, m.h - margin * 2);
    const targetTop = m.top + Math.max(margin, (m.h - fitH) / 2);
    let delta = cr.top - targetTop;
    // 限制单次滚动幅度，异常坐标也不会把页面甩到别处
    const maxStep = Math.max(120, m.h * 0.75);
    if (delta > maxStep) delta = maxStep; else if (delta < -maxStep) delta = -maxStep;
    if (Math.abs(delta) < 6) return false;
    kbLastAdjust = now; kbAdjustCount++;
    window.scrollTo(0, Math.max(0, window.scrollY + delta));
    return true;
  }
  function scheduleFit(delay) {
    clearTimeout(kbSettleTimer);
    kbSettleTimer = setTimeout(() => {
      kbSettleTimer = 0;
      requestAnimationFrame(() => {
        const m = vvMetrics();
        const diff = kbBaseHeight - m.h;
        const open = isTestInputFocused() && diff > 110;
        applyKbState(open, open ? diff : 0);
        if (open) keepTestInputVisible(false);
      });
    }, delay == null ? 0 : delay);
  }
  function onTestInputFocus() {
    kbAdjustCount = 0; kbLastAdjust = 0;
    // 等键盘弹出动画停稳再处理；iOS 动画期间 vv.resize 会不断重置这个定时器
    clearTimeout(kbSettleTimer);
    kbSettleTimer = setTimeout(() => {
      kbSettleTimer = 0;
      requestAnimationFrame(() => {
        const m = vvMetrics();
        const diff = kbBaseHeight - m.h;
        if (isTestInputFocused() && diff > 110) {
          applyKbState(true, diff);
          keepTestInputVisible(true);
        }
      });
    }, 260);
  }
  function setupKeyboardAvoidance() {
    kbBaseHeight = Math.max(window.innerHeight, (window.visualViewport && window.visualViewport.height) || 0);
    const vv = window.visualViewport;
    if (!vv) return;
    // 只在键盘动画停稳后处理一次：resize 连续触发时不断重置定时器，避免页面跟着动画抖
    const onViewportChange = () => {
      clearTimeout(kbSettleTimer);
      kbSettleTimer = setTimeout(() => {
        kbSettleTimer = 0;
        requestAnimationFrame(() => {
          const m = vvMetrics();
          if (m.h > kbBaseHeight) kbBaseHeight = m.h;
          if (!isTestInputFocused()) {
            if (m.h >= kbBaseHeight - 80) kbBaseHeight = Math.max(kbBaseHeight, m.h);
            applyKbState(false, 0);
            return;
          }
          const diff = kbBaseHeight - m.h;
          if (diff > 110) {
            applyKbState(true, diff);
            keepTestInputVisible(false);
          } else {
            applyKbState(false, 0);
          }
        });
      }, isIOS() ? 180 : 90);
    };
    vv.addEventListener("resize", onViewportChange);
    // 故意不监听 visualViewport 的 scroll：iOS 键盘动画、手指拖动都会高频触发，
    // 再叠加 scrollTo 会形成来回拉扯，就是闪屏的直接原因。
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("orientationchange", () => {
      releaseKeyboardState();
      kbBaseHeight = window.innerHeight;
      kbAdjustCount = 0; kbLastAdjust = 0;
    });
    document.addEventListener("focusin", (e) => {
      if (!e.target || e.target.id !== "tInput") return;
      kbAdjustCount = 0; kbLastAdjust = 0;
      onTestInputFocus();
      // 个别机型系统弹出键盘较慢，再补一次停稳检查（有冷却与次数上限，不会来回滚）
      setTimeout(() => {
        if (!isTestInputFocused()) return;
        const m = vvMetrics();
        const diff = kbBaseHeight - m.h;
        if (diff > 110) { applyKbState(true, diff); keepTestInputVisible(false); }
      }, 520);
    });
    document.addEventListener("focusout", (e) => {
      if (!e.target || e.target.id !== "tInput") return;
      setTimeout(() => {
        if (isTestInputFocused()) return;
        releaseKeyboardState();
      }, 120);
    });
  }

  function init() {
    setupKeyboardAvoidance();
    document.documentElement.setAttribute("data-theme", state.settings.theme || "light");
    document.getElementById("themeToggle").textContent = (state.settings.theme === "dark") ? "☀️" : "🌙";
    document.getElementById("themeToggle").onclick = () => {
      const t = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", t);
      state.settings.theme = t; save();
      document.getElementById("themeToggle").textContent = (t === "dark") ? "☀️" : "🌙";
    };
    document.querySelectorAll(".nav-btn").forEach(b => b.onclick = () => switchView(b.dataset.view));
    buildLevelBar(); buildLevelSelect();
    document.getElementById("browseList").addEventListener("click", onListClick);
    document.getElementById("wrongList").addEventListener("click", onListClick);
    let searchTimer = 0;
    const runSearch = () => {
      const q = browseQuery.trim();
      if (q) ensureAllLevels(() => { if (browseQuery.trim() === q) renderBrowse(); });
      else renderBrowse();
    };
    document.getElementById("searchInput").oninput = (e) => {
      browseQuery = e.target.value;
      if (currentView !== "browse") switchView("browse");
      clearTimeout(searchTimer);
      searchTimer = setTimeout(runSearch, 160);
    };
    document.querySelectorAll("#browseFilters .chip").forEach(c => c.onclick = () => {
      document.querySelectorAll("#browseFilters .chip").forEach(x => x.classList.remove("active"));
      c.classList.add("active"); browseFilter = c.dataset.filter; renderBrowse();
    });
    document.getElementById("cardScope").onchange = renderCardsFromScope;
    document.getElementById("cardShuffle").onclick = () => { cardQueue = cardQueue.slice().sort(() => Math.random() - 0.5); cardIndex = 0; renderCard(); };
    document.querySelectorAll('[data-go="cards"]').forEach(b => b.onclick = () => { switchView("cards"); });
    document.getElementById("testStart").onclick = startTest;
    document.getElementById("wrongReview").onclick = startWrongReview;
    document.getElementById("wrongClear").onclick = () => {
      if (!confirm("确定清空错题本？已掌握的进度会保留。")) return;
      for (const k in state.words) state.words[k].wrong = false;
      save(); refreshBadges(); renderWrong(); toast("错题本已清空");
    };
    document.getElementById("reviewBell").onclick = () => {
      switchView("cards");
      document.getElementById("cardScope").value = "due";
      ensureLevel(currentLevel, _renderCardsFromScope);
    };
    document.querySelectorAll("[data-close]").forEach(el => el.onclick = closeModal);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

    if (stateDirtyAfterPrune) save();
    refreshBadges();
    // Load only the active level first; the other five are prefetched one by
    // one during idle time (schedulePrefetch) instead of competing for
    // bandwidth in the same tick as the first render.
    ensureLevel(currentLevel, () => { switchView("browse"); schedulePrefetch(); });
    registerServiceWorker();
  }

  function registerServiceWorker() {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    if (typeof location === "undefined") return;
    if (location.protocol !== "https:" && location.hostname !== "localhost" && location.hostname !== "127.0.0.1") return;
    const reg = () => { try { navigator.serviceWorker.register("sw.js").catch(() => {}); } catch (e) {} };
    if (document.readyState === "complete") reg();
    else window.addEventListener("load", reg);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
