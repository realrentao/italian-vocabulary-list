/* Italiano 6000 — vocabulary learning app */
(function () {
  "use strict";
  const V = window.VOCAB;
  const LEVELS = V.order;
  const DAY = 86400000;
  const LS_KEY = "itvocab_v1";

  /* ---------- state ---------- */
  function defaultState() {
    return { words: {}, settings: { theme: "light" } };
  }
  let state = loadState();
  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(LS_KEY));
      if (s && s.words) return s;
    } catch (e) {}
    return defaultState();
  }
  function save() {
    localStorage.setItem(LS_KEY, JSON.stringify(state));
  }
  const key = (lvl, rank) => lvl + ":" + rank;
  function entry(lvl, rank) {
    const k = key(lvl, rank);
    if (!state.words[k]) state.words[k] = { status: "new", reps: 0, intervalDays: 0, due: 0, lastReviewed: 0, wrongCount: 0, correctCount: 0, wrong: false };
    return state.words[k];
  }
  function isDue(e) { return e.status !== "new" && e.due <= Date.now(); }

  /* SRS */
  function review(lvl, rank, correct) {
    const e = entry(lvl, rank);
    const now = Date.now();
    if (correct) {
      e.correctCount++; e.reps++; e.lastReviewed = now;
      e.status = e.reps >= 2 ? "known" : "learning";
      e.intervalDays = e.reps === 1 ? 1 : Math.min(e.intervalDays * 2, 30);
      e.due = now + e.intervalDays * DAY;
      e.wrong = false; // 答对即移出错题本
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
  function levelWords(lvl) { return V.levels[lvl].words; }
  function wrongList() {
    const out = [];
    for (const lvl of LEVELS)
      for (const w of levelWords(lvl))
        if (entry(lvl, w.rank).wrong) out.push({ lvl, w });
    return out;
  }
  function dueCountAll() {
    let n = 0;
    for (const lvl of LEVELS)
      for (const w of levelWords(lvl))
        if (isDue(entry(lvl, w.rank))) n++;
    return n;
  }

  /* ---------- audio ---------- */
  function play(url) {
    try {
      const a = new Audio(url);
      a.play().catch(() => {});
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
  function buildLevelBar() {
    const bar = document.getElementById("levelBar");
    bar.innerHTML = "";
    for (const lvl of LEVELS) {
      const b = document.createElement("button");
      b.className = "level-pill" + (lvl === currentLevel ? " active" : "");
      const total = levelWords(lvl).length;
      b.innerHTML = esc(lvl) + '<span class="lp-count">' + learnedCount(lvl) + "/" + total + "</span>";
      b.onclick = () => { setLevel(lvl); };
      bar.appendChild(b);
    }
  }
  function learnedCount(lvl) {
    let n = 0;
    for (const w of levelWords(lvl)) if (entry(lvl, w.rank).status === "known") n++;
    return n;
  }
  function buildLevelSelect() {
    const sel = document.getElementById("levelSelect");
    sel.innerHTML = "";
    for (const lvl of LEVELS) {
      const o = document.createElement("option");
      o.value = lvl; o.textContent = lvl + " · " + V.levels[lvl].title.split("（")[0].replace("意大利语高频词汇 · ", "");
      sel.appendChild(o);
    }
    sel.value = currentLevel;
    sel.onchange = () => setLevel(sel.value);
  }
  function setLevel(lvl) {
    currentLevel = lvl;
    buildLevelBar(); buildLevelSelect();
    if (currentView === "browse") renderBrowse();
    if (currentView === "cards") renderCardsFromScope();
    if (currentView === "test") {} // wait for start
  }

  function refreshBadges() {
    const wb = document.getElementById("wrongBadge");
    wb.textContent = wrongList().length;
    const bell = document.getElementById("reviewBell");
    const rc = dueCountAll();
    document.getElementById("reviewCount").textContent = rc;
    bell.classList.toggle("hidden", rc === 0);
    buildLevelBar();
  }

  /* ---------- view switching ---------- */
  function switchView(v) {
    currentView = v;
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.view === v));
    document.querySelectorAll(".view").forEach(s => s.classList.toggle("active", s.id === "view-" + v));
    if (v === "browse") renderBrowse();
    if (v === "cards") { document.getElementById("cardDone").classList.add("hidden"); renderCardsFromScope(); }
    if (v === "test") renderTest();
    if (v === "wrong") renderWrong();
    if (v === "progress") renderProgress();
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
          items.push({ lvl, w, e });
        }
      }
    } else {
      titleEl.textContent = V.levels[currentLevel].title;
      items = levelWords(currentLevel).map(w => ({ lvl: currentLevel, w, e: entry(currentLevel, w.rank) }))
        .filter(it => {
          if (browseFilter === "new" && it.e.status !== "new") return false;
          if (browseFilter === "learning" && it.e.status !== "learning") return false;
          if (browseFilter === "known" && it.e.status !== "known") return false;
          if (browseFilter === "wrong" && !it.e.wrong) return false;
          return true;
        });
    }
    list.innerHTML = "";
    if (!items.length) {
      empty.classList.remove("hidden");
      empty.textContent = q ? "没有匹配的单词。" : "这个等级还没有单词。";
      return;
    }
    empty.classList.add("hidden");
    const frag = document.createDocumentFragment();
    for (const it of items) {
      const w = it.w, e = it.e;
      const row = document.createElement("div");
      row.className = "word-row";
      const statusLabel = { new: "未学", learning: "学习中", known: "已掌握" }[e.status];
      const lvlChip = q ? '<span class="lvl-chip lvl-' + it.lvl + '">' + esc(it.lvl) + "</span>" : "";
      row.innerHTML =
        lvlChip +
        '<div class="wr-rank">#' + w.rank + "</div>" +
        '<div class="wr-word">' + esc(w.word) + "</div>" +
        '<div class="wr-pos">' + esc(w.pos) + "</div>" +
        '<div class="wr-meaning">' + esc(w.meaning) + "</div>" +
        '<div class="wr-notes" title="' + esc(w.notes) + '">' + esc(w.notes) + "</div>" +
        '<div class="wr-actions">' +
          '<span class="status-chip status-' + e.status + '">' + statusLabel + "</span>" +
          '<button class="mini-btn ' + (e.wrong ? "on" : "") + '" title="错题">★</button>' +
          '<button class="play-btn" title="播放发音">▶</button>' +
        "</div>";
      row.querySelector(".wr-word").onclick = () => openModal(it.lvl, w.rank);
      row.querySelector(".play-btn").onclick = (ev) => { ev.stopPropagation(); play(w.audio); };
      const star = row.querySelector(".mini-btn");
      star.onclick = (ev) => {
        ev.stopPropagation();
        const en = entry(it.lvl, w.rank);
        en.wrong = !en.wrong; if (en.wrong) en.status = "learning";
        save(); refreshBadges(); renderBrowse();
      };
      frag.appendChild(row);
    }
    list.appendChild(frag);
  }

  /* ---------- modal ---------- */
  let modalCtx = null;
  function openModal(lvl, rank) {
    const words = levelWords(lvl);
    const idx = words.findIndex(w => w.rank === rank);
    modalCtx = { lvl, idx };
    renderModal();
    document.getElementById("modal").classList.remove("hidden");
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
    c.querySelector("#mStar").onclick = () => { const en = entry(lvl, w.rank); en.wrong = !en.wrong; if (en.wrong) en.status = "learning"; save(); refreshBadges(); renderModal(); };
    c.querySelector("#mKnown").onclick = () => { markKnown(lvl, w.rank); toast("已标记为掌握"); refreshBadges(); renderModal(); };
    c.querySelector("#mPrev").onclick = () => { if (modalCtx.idx > 0) { modalCtx.idx--; renderModal(); } };
    c.querySelector("#mNext").onclick = () => { if (modalCtx.idx < levelWords(lvl).length - 1) { modalCtx.idx++; renderModal(); } };
  }
  function closeModal() { document.getElementById("modal").classList.add("hidden"); }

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
  }

  /* ---------- spelling test ---------- */
  let testQueue = [], testIndex = 0, testScore = 0, testTotal = 0, testOver = false;
  function renderTest() {
    const area = document.getElementById("testArea");
    area.innerHTML =
      '<div class="test-progress">选择范围与题量后点击「开始测试」。测试将播放发音并给出中文释义，请输入对应的意大利语单词。</div>';
    testOver = true; testQueue = [];
  }
  function startTest() {
    const scope = document.getElementById("testScope").value;
    const count = parseInt(document.getElementById("testCount").value, 10);
    let arr;
    if (scope === "wrong") arr = wrongList().map(o => ({ lvl: o.lvl, rank: o.w.rank }));
    else {
      arr = levelWords(currentLevel).map(w => ({ lvl: currentLevel, rank: w.rank }));
      if (scope === "due") arr = arr.filter(o => isDue(entry(o.lvl, o.rank)));
    }
    // shuffle
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
    testQueue = arr.slice(0, Math.min(count, arr.length));
    if (!testQueue.length) { document.getElementById("testArea").innerHTML = '<div class="empty">该范围没有可测试的单词。</div>'; return; }
    testIndex = 0; testScore = 0; testTotal = testQueue.length; testOver = false;
    renderTestQuestion();
  }
  function renderTestQuestion() {
    const area = document.getElementById("testArea");
    if (testIndex >= testQueue.length) { renderTestResult(); return; }
    const { lvl, rank } = testQueue[testIndex];
    const w = levelWords(lvl).find(x => x.rank === rank);
    area.innerHTML =
      '<div class="test-progress">第 ' + (testIndex + 1) + " / " + testTotal + " 题　得分：" + testScore + " / " + testIndex + "</div>" +
      '<div class="test-q"><div class="q-head"><div class="q-meaning">' + esc(w.meaning) + '</div>' +
        '<button class="play-btn" id="tPlay" title="播放发音">▶</button></div>' +
        '<input class="test-input" id="tInput" placeholder="输入意大利语单词…" autocomplete="off" />' +
        '<div class="test-feedback" id="tFeed"></div>' +
        '<div style="margin-top:12px;display:flex;gap:10px">' +
          '<button class="btn primary" id="tSubmit">提交</button>' +
          '<button class="btn ghost" id="tSkip">跳过</button>' +
        "</div></div>";
    const input = area.querySelector("#tInput");
    area.querySelector("#tPlay").onclick = () => play(w.audio);
    area.querySelector("#tSubmit").onclick = () => submitTest(w);
    area.querySelector("#tSkip").onclick = () => { testIndex++; renderTestQuestion(); };
    input.focus();
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") submitTest(w); });
    // auto-play once
    play(w.audio);
  }
  function submitTest(w) {
    const input = document.getElementById("tInput");
    const feed = document.getElementById("tFeed");
    const val = input.value.trim();
    if (!val) { feed.textContent = "请输入单词"; feed.className = "test-feedback no"; return; }
    const correct = norm(val) === norm(w.word);
    if (correct) {
      testScore++; review(w.lvl || currentLevel, w.rank, true);
      feed.innerHTML = '<span class="ok">✓ 正确！</span>'; feed.className = "test-feedback ok";
    } else {
      review(w.lvl || currentLevel, w.rank, false);
      feed.innerHTML = '<span class="no">✗ 正确写法：</span> <span class="correct">' + esc(w.word) + "</span>　（" + esc(w.pos) + "）";
      feed.className = "test-feedback no";
    }
    const btn = document.getElementById("tSubmit"); btn.disabled = true;
    input.disabled = true;
    refreshBadges();
    setTimeout(() => { testIndex++; renderTestQuestion(); }, 1100);
  }
  function renderTestResult() {
    const area = document.getElementById("testArea");
    const pct = testTotal ? Math.round((testScore / testTotal) * 100) : 0;
    area.innerHTML =
      '<div class="test-result"><div class="score">' + testScore + " / " + testTotal + "</div>" +
      "<p>正确率 " + pct + "%　" + (pct >= 80 ? "太棒了！👏" : pct >= 50 ? "不错，继续加油！" : "多复习几遍会更好 💪") + "</p>" +
      '<div style="display:flex;gap:10px;justify-content:center;margin-top:14px">' +
        '<button class="btn primary" id="tAgain">再来一次</button>' +
        '<button class="btn ghost" id="tWrong" ' + (wrongList().length ? "" : "disabled") + '>复习错题</button>' +
      "</div></div>";
    area.querySelector("#tAgain").onclick = () => startTest();
    const tw = area.querySelector("#tWrong");
    if (tw) tw.onclick = () => startWrongReview();
  }

  /* ---------- wrong list view ---------- */
  function renderWrong() {
    const list = document.getElementById("wrongList");
    const empty = document.getElementById("wrongEmpty");
    const items = wrongList();
    list.innerHTML = "";
    if (!items.length) { empty.classList.remove("hidden"); return; }
    empty.classList.add("hidden");
    const frag = document.createDocumentFragment();
    for (const { lvl, w } of items) {
      const e = entry(lvl, w.rank);
      const row = document.createElement("div");
      row.className = "word-row";
      row.innerHTML =
        '<div class="wr-rank">#' + w.rank + "</div>" +
        '<div class="wr-word">' + esc(w.word) + "</div>" +
        '<div class="wr-pos">' + esc(w.pos) + "</div>" +
        '<div class="wr-meaning">' + esc(w.meaning) + "</div>" +
        '<div class="wr-notes" title="' + esc(w.notes) + '">' + esc(w.notes) + "</div>" +
        '<div class="wr-actions">' +
          '<span class="status-chip status-learning">错 ' + e.wrongCount + " 次</span>" +
          '<button class="play-btn" title="播放">▶</button>' +
          '<button class="mini-btn on" title="移出错题本">✓</button>' +
        "</div>";
      row.querySelector(".wr-word").onclick = () => openModal(lvl, w.rank);
      row.querySelector(".play-btn").onclick = (ev) => { ev.stopPropagation(); play(w.audio); };
      row.querySelector(".mini-btn").onclick = (ev) => { ev.stopPropagation(); const en = entry(lvl, w.rank); en.wrong = false; save(); refreshBadges(); renderWrong(); };
      frag.appendChild(row);
    }
    list.appendChild(frag);
  }

  /* ---------- progress ---------- */
  function renderProgress() {
    const area = document.getElementById("progressArea");
    let total = 0, known = 0, learning = 0, neu = 0, wrong = 0, due = 0;
    for (const lvl of LEVELS) {
      for (const w of levelWords(lvl)) {
        const e = entry(lvl, w.rank); total++;
        if (e.status === "known") known++; else if (e.status === "learning") learning++; else neu++;
        if (e.wrong) wrong++; if (isDue(e)) due++;
      }
    }
    const pct = (x) => total ? Math.round((x / total) * 100) : 0;
    let html =
      '<div class="stat-grid">' +
        stat(total, "总词量") + stat(known, "已掌握") + stat(learning, "学习中") +
        stat(neu, "未学习") + stat(wrong, "错题数") + stat(due, "待复习") +
      "</div>" +
      '<h3 style="margin:18px 0 10px">各等级进度</h3>';
    for (const lvl of LEVELS) {
      const words = levelWords(lvl);
      const lt = words.length;
      let lk = 0, ll = 0;
      for (const w of words) { const e = entry(lvl, w.rank); if (e.status === "known") lk++; else if (e.status === "learning") ll++; }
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
    const items = wrongList();
    if (!items.length) { toast("错题本是空的"); return; }
    cardQueue = items.map(o => ({ lvl: o.lvl, rank: o.w.rank }));
    cardIndex = 0; cardSessionStats = { know: 0, dont: 0 };
    switchView("cards");
    document.getElementById("cardScope").value = "wrong";
    renderCard();
  }

  /* ---------- wire up ---------- */
  function init() {
    // theme
    document.documentElement.setAttribute("data-theme", state.settings.theme || "light");
    document.getElementById("themeToggle").textContent = (state.settings.theme === "dark") ? "☀️" : "🌙";
    document.getElementById("themeToggle").onclick = () => {
      const t = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", t);
      state.settings.theme = t; save();
      document.getElementById("themeToggle").textContent = (t === "dark") ? "☀️" : "🌙";
    };
    // nav
    document.querySelectorAll(".nav-btn").forEach(b => b.onclick = () => switchView(b.dataset.view));
    // level pills/select
    buildLevelBar(); buildLevelSelect();
    // search + filters
    document.getElementById("searchInput").oninput = (e) => {
      browseQuery = e.target.value;
      if (currentView !== "browse") switchView("browse");
      else renderBrowse();
    };
    document.querySelectorAll("#browseFilters .chip").forEach(c => c.onclick = () => {
      document.querySelectorAll("#browseFilters .chip").forEach(x => x.classList.remove("active"));
      c.classList.add("active"); browseFilter = c.dataset.filter; renderBrowse();
    });
    // cards
    document.getElementById("cardScope").onchange = renderCardsFromScope;
    document.getElementById("cardShuffle").onclick = () => { cardQueue = cardQueue.slice().sort(() => Math.random() - 0.5); cardIndex = 0; renderCard(); };
    document.querySelectorAll('[data-go="cards"]').forEach(b => b.onclick = () => { switchView("cards"); });
    // test
    document.getElementById("testStart").onclick = startTest;
    // wrong
    document.getElementById("wrongReview").onclick = startWrongReview;
    document.getElementById("wrongClear").onclick = () => {
      if (!confirm("确定清空错题本？已掌握的进度会保留。")) return;
      for (const lvl of LEVELS) for (const w of levelWords(lvl)) entry(lvl, w.rank).wrong = false;
      save(); refreshBadges(); renderWrong(); toast("错题本已清空");
    };
    // review bell
    document.getElementById("reviewBell").onclick = () => {
      switchView("cards");
      document.getElementById("cardScope").value = "due";
      renderCardsFromScope();
    };
    // modal close
    document.querySelectorAll("[data-close]").forEach(el => el.onclick = closeModal);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

    refreshBadges();
    switchView("browse");
  }
  document.addEventListener("DOMContentLoaded", init);
})();
