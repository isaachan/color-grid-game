/* ===== 同色成行 — same-color lines puzzle =====
 * Pure front-end vanilla JS. Open index.html in any browser.
 * Interaction: press a tile, drag onto an adjacent tile, release to swap.
 */
(function () {
  "use strict";

  var STORAGE_KEY = "color-grid-game-v2";

  var PALETTE = ["#FF4D5E", "#FF9E2C", "#FFD23F", "#3FBF5F", "#19B6C9", "#3E7BFA", "#9B5BFF", "#FF5FA8"];
  var BADGES = ["#FFB72B", "#B6AEC7", "#E0915A", "#cfc8dd", "#cfc8dd"];

  var STR = {
    cn: {
      title: "同色成行", neww: "新局", steps: "步数", best: "最佳", progress: "进度",
      noPlayer: "未选择玩家", addOpt: "＋ 添加新玩家…", settings: "设置", language: "语言",
      appearance: "外观", sound: "音效", leaderboard: "排行榜",
      emptyBoard: "这个尺寸还没有成绩，通关一局来抢占榜首吧。",
      addPlayer: "添加玩家", enterName: "输入名称", add: "添加", win: "通关啦！",
      thisRun: "本局步数", sizeBest: "尺寸最佳", newRecord: "🏆 新纪录！", playAgain: "再来一局",
      rowMode: "每一行都同色", colMode: "每一列都同色",
      capA: "按住方块拖到相邻方块松手即可交换 · 让每行", capOr: "或", capB: "每列同色即通关",
      light: "浅色", dark: "深色", system: "系统", on: "开", off: "关", stepUnit: "步",
      tapSound: "点一下开启音效",
      audioDebug: "音频诊断", audioTest: "测试音效",
      audioDiagEnv: "环境", audioDiagUnlocked: "解锁", audioDiagTip: "按钮",
      audioDiagWebAudio: "WebAudio", audioDiagHtmlAudio: "HTMLAudio", audioDiagBridge: "桥接",
      audioDiagEvent: "最近事件", audioDiagAction: "最近动作", audioDiagPlay: "播放结果", audioDiagError: "错误",
    },
    en: {
      title: "Color Lines", neww: "New", steps: "Moves", best: "Best", progress: "Progress",
      noPlayer: "No player", addOpt: "＋ Add player…", settings: "Settings", language: "Language",
      appearance: "Appearance", sound: "Sound", leaderboard: "Leaderboard",
      emptyBoard: "No scores at this size yet — win a round to top the board.",
      addPlayer: "Add player", enterName: "Enter name", add: "Add", win: "You win!",
      thisRun: "This run", sizeBest: "Best", newRecord: "🏆 New record!", playAgain: "Play again",
      rowMode: "Every row matches", colMode: "Every column matches",
      capA: "Drag a tile onto an adjacent tile to swap · clear every row ", capOr: "or", capB: " column to win",
      light: "Light", dark: "Dark", system: "System", on: "On", off: "Off", stepUnit: "",
      tapSound: "Tap to enable sound",
      audioDebug: "Audio Debug", audioTest: "Test Sound",
      audioDiagEnv: "Env", audioDiagUnlocked: "Unlocked", audioDiagTip: "Tip",
      audioDiagWebAudio: "WebAudio", audioDiagHtmlAudio: "HTMLAudio", audioDiagBridge: "Bridge",
      audioDiagEvent: "Event", audioDiagAction: "Action", audioDiagPlay: "Play", audioDiagError: "Error",
    },
  };

  /* ---------- state ---------- */
  var state = {
    users: [], activeUserId: null, boardSize: 4,
    lang: "cn", appearance: "system", soundOn: true,
    cells: [], steps: 0, won: false, winMode: null, boardPx: 380,
  };
  var drag = { active: false, id: null, origin: null, x: 0, y: 0, hover: null };
  var tileEls = {}; // id -> element
  var boardRect = null;
  var audioCtx = null;
  var audioUnlockInFlight = null;
  var audioUnlockCleanup = null;
  var htmlAudioUnlocked = false;
  var audioTipAttemptInFlight = false;
  var winHandled = false;
  var lastResult = null;
  var audioDiag = {
    env: "-",
    unlocked: "no",
    tip: "-",
    webAudio: "unknown",
    htmlAudio: "unknown",
    bridge: "idle",
    event: "init",
    action: "idle",
    play: "none",
    error: "none",
  };

  var el = {};

  /* ---------- helpers ---------- */
  function L() { return STR[state.lang] || STR.cn; }
  function clampSize(v) { var n = parseInt(v, 10); return !isFinite(n) ? 4 : Math.max(3, Math.min(7, n)); }
  function sizeLabel() { return state.boardSize + "×" + state.boardSize; }
  function activeUser() { for (var i = 0; i < state.users.length; i++) if (state.users[i].id === state.activeUserId) return state.users[i]; return null; }
  function makeId() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return "u-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  }
  function shade(hex, amt) {
    var c = parseInt(hex.slice(1), 16);
    var r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
    var t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    r = Math.round(r + (t - r) * p); g = Math.round(g + (t - g) * p); b = Math.round(b + (t - b) * p);
    return "rgb(" + r + "," + g + "," + b + ")";
  }
  function geom() {
    var gap = Math.max(6, Math.round(state.boardPx * 0.022));
    var tile = (state.boardPx - gap * (state.boardSize - 1)) / state.boardSize;
    return { gap: gap, tile: tile };
  }
  function adjacent(a, b, size) {
    var ar = Math.floor(a / size), ac = a % size, br = Math.floor(b / size), bc = b % size;
    return Math.abs(ar - br) + Math.abs(ac - bc) === 1;
  }
  function isCoarsePointerDevice() {
    return !!(window.matchMedia && (window.matchMedia("(pointer: coarse)").matches || window.matchMedia("(hover: none)").matches));
  }
  function supportsWebAudio() {
    return typeof window !== "undefined" && !!(window.AudioContext || window.webkitAudioContext);
  }
  function supportsHtmlAudio() {
    return !!(el.audioUnlock && typeof el.audioUnlock.play === "function");
  }
  function supportsAnyAudio() {
    return supportsWebAudio() || supportsHtmlAudio();
  }
  function isAudioUnlocked() {
    return (!!audioCtx && audioCtx.state === "running") || htmlAudioUnlocked;
  }
  function detectAudioEnv() {
    var ua = navigator.userAgent || "";
    if (/MicroMessenger/i.test(ua)) return "WeChat";
    if (/Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|MicroMessenger/i.test(ua)) return "Safari";
    if (/CriOS/i.test(ua)) return "Chrome iOS";
    return "Other";
  }
  function preferHtmlAudioUnlock() {
    var env = detectAudioEnv();
    return env === "Safari" || env === "WeChat";
  }
  function diagText(value) {
    if (value == null || value === "") return "-";
    return String(value);
  }
  function setDiag(key, value) {
    audioDiag[key] = value;
    renderAudioDebug();
  }
  function renderAudioDebug() {
    if (!el.diagEnv) return;
    audioDiag.env = detectAudioEnv();
    audioDiag.unlocked = isAudioUnlocked() ? "yes" : "no";
    audioDiag.tip = el.audioTip && !el.audioTip.hidden ? "visible" : "hidden";
    audioDiag.webAudio = supportsWebAudio()
      ? (audioCtx ? audioCtx.state : "supported:not-created")
      : "unsupported";
    audioDiag.htmlAudio = supportsHtmlAudio()
      ? ("unlock rs=" + el.audioUnlock.readyState + " net=" + el.audioUnlock.networkState)
      : "unsupported";
    el.diagEnv.textContent = diagText(audioDiag.env);
    el.diagUnlocked.textContent = diagText(audioDiag.unlocked);
    el.diagTip.textContent = diagText(audioDiag.tip);
    el.diagWebAudio.textContent = diagText(audioDiag.webAudio);
    el.diagHtmlAudio.textContent = diagText(audioDiag.htmlAudio);
    el.diagBridge.textContent = diagText(audioDiag.bridge);
    el.diagEvent.textContent = diagText(audioDiag.event);
    el.diagAction.textContent = diagText(audioDiag.action);
    el.diagPlay.textContent = diagText(audioDiag.play);
    el.diagError.textContent = diagText(audioDiag.error);
  }

  /* ---------- persistence ---------- */
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      var users = Array.isArray(s.users) ? s.users.map(function (u) {
        return {
          id: typeof u.id === "string" ? u.id : makeId(),
          name: String(u.name || "玩家").slice(0, 16),
          bestScores: u.bestScores && typeof u.bestScores === "object" ? u.bestScores : {},
        };
      }) : [];
      var hasActive = users.some(function (u) { return u.id === s.activeUserId; });
      state.users = users;
      state.activeUserId = hasActive ? s.activeUserId : (users[0] ? users[0].id : null);
      state.boardSize = clampSize(s.boardSize || 4);
      state.lang = s.lang === "en" ? "en" : "cn";
      state.appearance = ["light", "dark", "system"].indexOf(s.appearance) >= 0 ? s.appearance : "system";
      state.soundOn = s.soundOn === false ? false : true;
    } catch (e) {}
  }
  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      users: state.users, activeUserId: state.activeUserId, boardSize: state.boardSize,
      lang: state.lang, appearance: state.appearance, soundOn: state.soundOn,
    }));
  }

  /* ---------- board build / scramble ---------- */
  function pairs(size) {
    var out = [];
    for (var r = 0; r < size; r++) for (var col = 0; col < size; col++) {
      var i = r * size + col;
      if (col + 1 < size) out.push({ a: i, b: i + 1, k: i + ":" + (i + 1), rk: (i + 1) + ":" + i });
      if (r + 1 < size) out.push({ a: i, b: i + size, k: i + ":" + (i + size), rk: (i + size) + ":" + i });
    }
    return out;
  }
  function scramble(size) {
    var mode = Math.random() < 0.5 ? "rows" : "cols";
    var board = [];
    for (var r = 0; r < size; r++) for (var col = 0; col < size; col++) board.push(mode === "rows" ? r : col);
    var ps = pairs(size);
    var mix = Math.max(60, size * size * 7);
    var lastRev = "";
    for (var i = 0; i < mix; i++) {
      var choices = ps.filter(function (p) { return p.k !== lastRev; });
      var p = choices[Math.floor(Math.random() * choices.length)] || ps[0];
      var t = board[p.a]; board[p.a] = board[p.b]; board[p.b] = t;
      lastRev = p.rk;
    }
    if (checkWin(board, size).won) return scramble(size);
    return board;
  }
  function scrambleCells(size) {
    return scramble(size).map(function (c, i) { return { id: i, c: c }; });
  }

  function checkWin(arr, size) {
    var p = progress(arr, size);
    if (p.rows === size) return { won: true, mode: "rows" };
    if (p.cols === size) return { won: true, mode: "cols" };
    return { won: false, mode: null };
  }
  function progress(arr, size) {
    var rows = 0, cols = 0, r, c, f, u;
    for (r = 0; r < size; r++) { f = arr[r * size]; u = true; for (c = 1; c < size; c++) if (arr[r * size + c] !== f) { u = false; break; } if (u) rows++; }
    for (c = 0; c < size; c++) { f = arr[c]; u = true; for (r = 1; r < size; r++) if (arr[r * size + c] !== f) { u = false; break; } if (u) cols++; }
    return { rows: rows, cols: cols };
  }

  /* ---------- sound ---------- */
  function releaseAudioUnlockListeners() {
    if (typeof audioUnlockCleanup === "function") {
      audioUnlockCleanup();
      audioUnlockCleanup = null;
    }
  }
  function primeAudio() {
    if (!audioCtx) return false;
    try {
      var buffer = audioCtx.createBuffer(1, 1, 22050);
      var src = audioCtx.createBufferSource();
      var gain = audioCtx.createGain();
      src.buffer = buffer;
      gain.gain.value = 0.00001;
      src.connect(gain);
      gain.connect(audioCtx.destination);
      src.start(0);
      return true;
    } catch (e) {
      return false;
    }
  }
  function getAudioEl(name) {
    if (name === "win") return el.audioWin;
    if (name === "unlock") return el.audioUnlock;
    return el.audioBlip;
  }
  function prepareAudioEl(audio, volume) {
    if (!audio) return;
    audio.muted = false;
    audio.defaultMuted = false;
    audio.volume = volume == null ? 1 : volume;
    audio.currentTime = 0;
    setDiag("action", "prepare " + (audio.id || "audio"));
  }
  function playHtmlClip(name, volume) {
    if (!supportsHtmlAudio()) return Promise.resolve(false);
    try {
      var audio = getAudioEl(name);
      if (!audio) return Promise.resolve(false);
      setDiag("action", "html play " + name);
      prepareAudioEl(audio, volume);
      var playResult = audio.play();
      return Promise.resolve(playResult)
        .then(function () {
          htmlAudioUnlocked = true;
          setDiag("play", "html ok " + name);
          setDiag("error", "none");
          releaseAudioUnlockListeners();
          renderAudioTip();
          return true;
        })
        .catch(function (err) {
          setDiag("play", "html blocked " + name);
          setDiag("error", err && err.name ? err.name + ": " + err.message : "html play failed");
          return false;
        });
    } catch (e) {
      setDiag("play", "html exception " + name);
      setDiag("error", e && e.message ? e.message : "html exception");
      return Promise.resolve(false);
    }
  }
  function unlockHtmlAudioFromBridge() {
    if (!supportsHtmlAudio()) return;
    setDiag("bridge", "ready");
    setDiag("event", "WeixinJSBridgeReady");
    playHtmlClip("unlock", 0.0001).then(function (ok) {
      if (!ok) return;
      try {
        el.audioUnlock.pause();
        el.audioUnlock.currentTime = 0;
      } catch (e) {}
      renderAudioTip();
    });
  }
  function bindAudioUnlock() {
    if (audioUnlockCleanup) return;
    var target = document;
    var events = ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "click", "keydown"];
    var handler = function (evt) {
      setDiag("event", "doc " + evt.type);
      ensureAudio();
    };
    events.forEach(function (name) {
      target.addEventListener(name, handler, { passive: true, capture: true });
    });
    audioUnlockCleanup = function () {
      events.forEach(function (name) {
        target.removeEventListener(name, handler, { capture: true });
      });
      document.removeEventListener("WeixinJSBridgeReady", unlockHtmlAudioFromBridge);
      document.removeEventListener("YixinJSBridgeReady", unlockHtmlAudioFromBridge);
    };
    document.addEventListener("WeixinJSBridgeReady", unlockHtmlAudioFromBridge, false);
    document.addEventListener("YixinJSBridgeReady", unlockHtmlAudioFromBridge, false);
  }
  function ensureAudio(opts) {
    try {
      var shouldPreview = !!(opts && opts.preview) && state.soundOn;
      var allowHtmlFallback = !opts || opts.allowHtmlFallback !== false;
      setDiag("action", "ensureAudio" + (shouldPreview ? " preview" : ""));

      if (allowHtmlFallback && preferHtmlAudioUnlock() && supportsHtmlAudio() && !htmlAudioUnlocked) {
        setDiag("action", "prefer html unlock");
        return playHtmlClip(shouldPreview ? "unlock" : "blip", shouldPreview ? 1 : 0.001);
      }

      if (supportsWebAudio()) {
        if (!audioCtx) {
          var AC = window.AudioContext || window.webkitAudioContext;
          if (AC) {
            audioCtx = new AC();
            if ("onstatechange" in audioCtx) audioCtx.onstatechange = renderAudioTip;
            setDiag("webAudio", "created:" + audioCtx.state);
          }
        }
        if (audioCtx && audioCtx.state === "running") {
          primeAudio();
          if (shouldPreview) {
            tone(660, 0, 0.24, 0.38, "sine");
            tone(990, 0.07, 0.26, 0.3, "triangle");
          }
          releaseAudioUnlockListeners();
          renderAudioTip();
          setDiag("play", "web ok");
          setDiag("error", "none");
          return Promise.resolve(true);
        }
        if (audioCtx) {
          if (audioUnlockInFlight) return audioUnlockInFlight;
          primeAudio();
          setDiag("action", "resume webaudio");
          var resumeResult = typeof audioCtx.resume === "function" ? audioCtx.resume() : true;
          var resumePromise = Promise.resolve(resumeResult);
          var timeoutPromise = new Promise(function (resolve) {
            window.setTimeout(function () {
              resolve("timeout");
            }, 250);
          });
          audioUnlockInFlight = Promise.race([resumePromise, timeoutPromise])
            .catch(function () { return false; })
            .then(function (resumeState) {
              primeAudio();
              var ok = !!audioCtx && audioCtx.state === "running";
              if (ok && shouldPreview) {
                tone(660, 0, 0.24, 0.38, "sine");
                tone(990, 0.07, 0.26, 0.3, "triangle");
              }
              if (ok) releaseAudioUnlockListeners();
              renderAudioTip();
              if (ok) {
                setDiag("play", "web resume ok");
                setDiag("error", "none");
                return true;
              }
              setDiag("play", resumeState === "timeout" ? "web resume timeout" : "web resume blocked");
              if (!allowHtmlFallback) return false;
              return playHtmlClip(shouldPreview ? "unlock" : "blip", shouldPreview ? 1 : 0.001);
            })
            .finally(function () {
              audioUnlockInFlight = null;
            });

          return audioUnlockInFlight;
        }
      }

      if (allowHtmlFallback) return playHtmlClip(shouldPreview ? "unlock" : "blip", shouldPreview ? 1 : 0.001);
      renderAudioTip();
      return Promise.resolve(false);
    } catch (e) {
      setDiag("error", e && e.message ? e.message : "ensureAudio exception");
      if (!opts || opts.allowHtmlFallback !== false) return playHtmlClip(shouldPreview ? "unlock" : "blip", shouldPreview ? 1 : 0.001);
      renderAudioTip();
      return Promise.resolve(false);
    }
  }
  function tone(freq, start, dur, gain, type) {
    if (!audioCtx || audioCtx.state === "closed") return;
    var o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || "triangle"; o.frequency.value = freq;
    var t = audioCtx.currentTime + start;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(t); o.stop(t + dur + 0.03);
  }
  function playSound(webFn, htmlClip) {
    if (!state.soundOn) return;
    if (audioCtx && audioCtx.state === "running") {
      webFn();
      return;
    }
    if (htmlAudioUnlocked) {
      playHtmlClip(htmlClip || "blip", 1);
      return;
    }
    Promise.resolve(ensureAudio({ allowHtmlFallback: true })).then(function (ok) {
      if (!ok) return;
      if (audioCtx && audioCtx.state === "running") webFn();
      else if (htmlAudioUnlocked) playHtmlClip(htmlClip || "blip", 1);
    });
  }
  function blip() {
    playSound(function () {
      tone(740, 0, 0.15, 0.28, "sine");
      tone(1108.7, 0.05, 0.16, 0.22, "triangle");
    }, "blip");
  }
  function winChime() {
    playSound(function () {
      [523.3, 659.3, 784, 1046.5].forEach(function (f, i) { tone(f, i * 0.1, 0.34, 0.24, i === 3 ? "sine" : "triangle"); });
    }, "win");
  }

  /* ---------- theme ---------- */
  function resolvedTheme() {
    if (state.appearance === "dark") return "dark";
    if (state.appearance === "light") return "light";
    return (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  }
  function applyTheme() { el.app.setAttribute("data-theme", resolvedTheme()); }

  /* ---------- board DOM ---------- */
  function buildBoard() {
    state.cells = scrambleCells(state.boardSize);
    tileEls = {};
    el.board.classList.remove("won");
    el.board.innerHTML = "";
    state.cells.forEach(function (cell) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "tile";
      b.setAttribute("data-id", cell.id);
      el.board.appendChild(b);
      tileEls[cell.id] = b;
    });
    layout();
  }

  function measure() {
    var w = el.boardWrap.clientWidth || 360;
    var px = Math.max(200, Math.min(w, window.innerHeight - 268, 520));
    if (Math.abs(px - state.boardPx) > 1) { state.boardPx = px; }
    el.board.style.width = state.boardPx + "px";
    el.board.style.height = state.boardPx + "px";
    layout();
  }

  function layout() {
    var g = geom(), gap = g.gap, tile = g.tile;
    var radius = Math.max(10, tile * 0.24);
    var glossy = true;
    // origin placeholder
    var ph = el.board.querySelector(".tile-placeholder");
    if (drag.active && drag.origin != null) {
      if (!ph) { ph = document.createElement("div"); ph.className = "tile-placeholder"; el.board.insertBefore(ph, el.board.firstChild); }
      var prow = Math.floor(drag.origin / state.boardSize), pcol = drag.origin % state.boardSize;
      ph.style.width = tile + "px"; ph.style.height = tile + "px"; ph.style.borderRadius = radius + "px";
      ph.style.transform = "translate(" + pcol * (tile + gap) + "px," + prow * (tile + gap) + "px)";
    } else if (ph) {
      ph.parentNode.removeChild(ph);
    }

    state.cells.forEach(function (cell, pos) {
      var node = tileEls[cell.id];
      if (!node) return;
      var row = Math.floor(pos / state.boardSize), col = pos % state.boardSize;
      var gx = col * (tile + gap), gy = row * (tile + gap);
      var isDrag = drag.active && cell.id === drag.id;
      var isHover = !isDrag && drag.active && drag.hover === pos;
      var color = PALETTE[cell.c % PALETTE.length];

      node.setAttribute("data-index", pos);
      node.style.width = tile + "px";
      node.style.height = tile + "px";
      node.style.borderRadius = radius + "px";
      node.style.background = glossy
        ? "radial-gradient(125% 125% at 30% 22%, " + shade(color, 0.55) + " 0%, " + color + " 46%, " + shade(color, -0.3) + " 100%)"
        : color;

      var box;
      if (isDrag) box = "inset 0 3px 3px rgba(255,255,255,.55), inset 0 -8px 14px rgba(0,0,0,.20), 0 22px 32px rgba(15,8,30,.42)";
      else if (isHover) box = "inset 0 3px 3px rgba(255,255,255,.55), inset 0 -8px 14px rgba(0,0,0,.20), 0 0 0 4px rgba(255,255,255,.92), 0 8px 16px rgba(0,0,0,.22)";
      else box = "inset 0 3px 3px rgba(255,255,255,.55), inset 0 -8px 14px rgba(0,0,0,.20), 0 6px 12px rgba(0,0,0,.22)";
      node.style.boxShadow = box;

      var tx = isDrag ? (drag.x - tile / 2) : gx;
      var ty = isDrag ? (drag.y - tile / 2) : gy;
      var scale = isDrag ? 1.12 : (isHover ? 1.04 : 1);
      node.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + scale + ")";
      node.style.transition = isDrag ? "none" : "transform 200ms cubic-bezier(.2,.85,.3,1.05), box-shadow 150ms ease";
      node.style.zIndex = isDrag ? 40 : (isHover ? 5 : 1);
      node.style.pointerEvents = isDrag ? "none" : "auto";
      node.style.filter = isHover ? "brightness(1.05)" : "none";
    });
  }

  /* ---------- drag interaction ---------- */
  function onPointerDown(e) {
    if (state.won) return;
    var tile = e.target.closest("[data-index]");
    if (!tile) return;
    e.preventDefault();
    ensureAudio();
    var pos = Number(tile.getAttribute("data-index"));
    boardRect = el.board.getBoundingClientRect();
    drag.active = true;
    drag.id = state.cells[pos].id;
    drag.origin = pos;
    drag.x = e.clientX - boardRect.left;
    drag.y = e.clientY - boardRect.top;
    drag.hover = null;
    if (state.showPanel) { /* no-op */ }
    layout();
  }
  function onPointerMove(e) {
    if (!drag.active || !boardRect) return;
    if (e.cancelable) e.preventDefault();
    drag.x = e.clientX - boardRect.left;
    drag.y = e.clientY - boardRect.top;
    drag.hover = hoverCell(drag.x, drag.y);
    layout();
  }
  function hoverCell(x, y) {
    var g = geom(), step = g.tile + g.gap;
    var col = Math.floor(x / step), row = Math.floor(y / step);
    if (col < 0 || col >= state.boardSize || row < 0 || row >= state.boardSize) return null;
    var pos = row * state.boardSize + col;
    return adjacent(pos, drag.origin, state.boardSize) ? pos : null;
  }
  function onPointerUp() {
    if (!drag.active) return;
    drag.active = false;
    var target = drag.hover, origin = drag.origin;
    drag.id = null; drag.origin = null; drag.hover = null;
    if (target != null && origin != null && target !== origin) commitSwap(origin, target);
    else layout();
  }
  function commitSwap(a, b) {
    blip();
    var changed = state.cells[a].c !== state.cells[b].c;
    var t = state.cells[a]; state.cells[a] = state.cells[b]; state.cells[b] = t;
    if (changed) state.steps += 1;
    layout();
    updateStats();
    var win = checkWin(state.cells.map(function (c) { return c.c; }), state.boardSize);
    if (win.won) { state.won = true; state.winMode = win.mode; onWin(); }
  }

  function onWin() {
    if (winHandled) return;
    winHandled = true;
    drag.active = false;
    el.board.classList.add("won");
    lastResult = recordScore();
    winChime();
    showWinCard();
    launchConfetti();
    renderLeaderboard();
  }
  function recordScore() {
    var user = activeUser(), isNewBest = false;
    if (user) {
      var key = String(state.boardSize), prev = user.bestScores[key];
      if (prev == null || state.steps < prev) { user.bestScores[key] = state.steps; isNewBest = true; }
      save();
    }
    return { steps: state.steps, mode: state.winMode, isNewBest: isNewBest, best: user ? user.bestScores[String(state.boardSize)] : state.steps };
  }

  /* ---------- win card + confetti ---------- */
  function showWinCard() {
    var l = L(), r = lastResult || {};
    var wrap = document.createElement("div");
    wrap.className = "win-card-wrap";
    var modeLabel = r.mode === "cols" ? l.colMode : l.rowMode;
    var badge = r.isNewBest ? '<div class="win-badge">' + l.newRecord + "</div>" : "";
    wrap.innerHTML =
      '<div class="win-card">' +
      '<div class="win-emoji">🎉</div>' +
      '<div class="win-title">' + l.win + "</div>" +
      '<div class="win-mode">' + modeLabel + "</div>" +
      '<div class="win-nums">' +
      '<div><div class="win-num" style="color:#7B7BFF">' + (r.steps != null ? r.steps : "—") + '</div><div class="win-num-l">' + l.thisRun + "</div></div>" +
      '<div><div class="win-num" style="color:#FF6FA0">' + (r.best != null ? r.best : "—") + '</div><div class="win-num-l">' + l.sizeBest + "</div></div>" +
      "</div>" + badge +
      '<div><button class="btn-primary win-again">' + l.playAgain + "</button></div>" +
      "</div>";
    wrap.querySelector(".win-again").addEventListener("click", newGame);
    el.board.appendChild(wrap);
  }
  function launchConfetti() {
    el.confetti.innerHTML = "";
    el.confetti.hidden = false;
    for (var i = 0; i < 110; i++) {
      var s = document.createElement("span");
      var size = 7 + Math.random() * 9;
      s.style.left = (Math.random() * 100) + "%";
      s.style.width = size + "px";
      s.style.height = size * (0.6 + Math.random() * 0.8) + "px";
      s.style.background = PALETTE[i % PALETTE.length];
      s.style.borderRadius = Math.random() < 0.5 ? "3px" : "50%";
      s.style.animation = "confetti-fall " + (2.4 + Math.random() * 1.8) + "s linear " + (Math.random() * 0.6) + "s forwards";
      el.confetti.appendChild(s);
    }
  }
  function clearCelebration() {
    el.confetti.hidden = true;
    el.confetti.innerHTML = "";
    var card = el.board.querySelector(".win-card-wrap");
    if (card) card.parentNode.removeChild(card);
  }

  /* ---------- game flow ---------- */
  function newGame() {
    winHandled = false; lastResult = null;
    drag.active = false; drag.id = null; drag.origin = null; drag.hover = null;
    state.steps = 0; state.won = false; state.winMode = null;
    clearCelebration();
    buildBoard();
    updateStats();
    renderLeaderboard();
  }
  function changeSize(n) {
    state.boardSize = clampSize(n);
    save();
    renderChrome();
    newGame();
  }

  /* ---------- rendering ---------- */
  function updateStats() {
    var prog = progress(state.cells.map(function (c) { return c.c; }), state.boardSize);
    var pct = Math.round((Math.max(prog.rows, prog.cols) / state.boardSize) * 100);
    var user = activeUser();
    el.steps.textContent = String(state.steps);
    el.best.textContent = user && user.bestScores[String(state.boardSize)] != null ? String(user.bestScores[String(state.boardSize)]) : "—";
    el.progress.textContent = pct + "%";
  }

  function renderI18n() {
    var l = L();
    document.querySelectorAll("[data-i18n]").forEach(function (n) {
      var k = n.getAttribute("data-i18n");
      if (l[k] != null) n.textContent = l[k];
    });
    document.querySelectorAll("[data-i18n-ph]").forEach(function (n) {
      var k = n.getAttribute("data-i18n-ph");
      if (l[k] != null) n.setAttribute("placeholder", l[k]);
    });
    el.bestLabel.textContent = sizeLabel() + " " + l.best;
    el.caption.innerHTML = l.capA + "<b>" + l.capOr + "</b>" + l.capB;
  }

  function renderPlayers() {
    var l = L();
    var opts = '<option value="">' + l.noPlayer + "</option>";
    state.users.forEach(function (u) {
      opts += '<option value="' + u.id + '"' + (u.id === state.activeUserId ? " selected" : "") + ">" + escapeHtml(u.name) + "</option>";
    });
    opts += '<option value="__add__">' + l.addOpt + "</option>";
    el.playerSelect.innerHTML = opts;
    el.playerSelect.value = state.activeUserId || "";
  }

  function renderLeaderboard() {
    var l = L(), key = String(state.boardSize);
    var rows = state.users
      .filter(function (u) { return Number.isInteger(u.bestScores[key]); })
      .sort(function (a, b) { return a.bestScores[key] - b.bestScores[key] || a.name.localeCompare(b.name); })
      .slice(0, 5);
    if (!rows.length) {
      el.leaderboard.innerHTML = '<div class="lb-empty">' + l.emptyBoard + "</div>";
      return;
    }
    el.leaderboard.innerHTML = rows.map(function (u, i) {
      var score = (u.bestScores[key] + " " + l.stepUnit).trim();
      return '<div class="lb-row">' +
        '<span class="lb-rank" style="background:' + (BADGES[i] || "#cfc8dd") + '">' + (i + 1) + "</span>" +
        '<span class="lb-name">' + escapeHtml(u.name) + "</span>" +
        '<span class="lb-score">' + score + "</span></div>";
    }).join("");
  }

  function renderSeg(container, items) {
    container.innerHTML = "";
    items.forEach(function (it) {
      var b = document.createElement("button");
      b.textContent = it.label;
      if (it.active) b.className = "active";
      b.addEventListener("click", it.onClick);
      container.appendChild(b);
    });
  }
  function renderSettings() {
    var l = L();
    renderSeg(el.langSeg, [
      { label: "中文", active: state.lang === "cn", onClick: function () { state.lang = "cn"; save(); renderChrome(); } },
      { label: "EN", active: state.lang === "en", onClick: function () { state.lang = "en"; save(); renderChrome(); } },
    ]);
    renderSeg(el.apprSeg, [
      { label: l.light, active: state.appearance === "light", onClick: function () { state.appearance = "light"; save(); applyTheme(); renderSettings(); } },
      { label: l.dark, active: state.appearance === "dark", onClick: function () { state.appearance = "dark"; save(); applyTheme(); renderSettings(); } },
      { label: l.system, active: state.appearance === "system", onClick: function () { state.appearance = "system"; save(); applyTheme(); renderSettings(); } },
    ]);
    renderSeg(el.soundSeg, [
      { label: l.on, active: state.soundOn === true, onClick: function () { ensureAudio(); state.soundOn = true; save(); renderSettings(); renderAudioTip(); blip(); } },
      { label: l.off, active: state.soundOn === false, onClick: function () { state.soundOn = false; save(); renderSettings(); renderAudioTip(); } },
    ]);
  }

  function renderAudioTip() {
    if (!el.audioTip) return;
    var visible = supportsAnyAudio() && isCoarsePointerDevice() && state.soundOn && !isAudioUnlocked();
    el.audioTip.hidden = !visible;
    el.audioTip.setAttribute("aria-hidden", visible ? "false" : "true");
    renderAudioDebug();
  }

  function handleAudioTipActivate(e) {
    if (e && e.cancelable) e.preventDefault();
    setDiag("event", "tip " + (e && e.type ? e.type : "unknown"));
    if (audioTipAttemptInFlight || isAudioUnlocked()) return;
    audioTipAttemptInFlight = true;
    ensureAudio({ preview: true }).then(function () {
      renderAudioTip();
    }).finally(function () {
      audioTipAttemptInFlight = false;
    });
  }

  function renderChrome() {
    el.sizeLabel.textContent = sizeLabel();
    el.lbSize.textContent = sizeLabel();
    renderI18n();
    renderPlayers();
    renderLeaderboard();
    renderSettings();
    updateStats();
    renderAudioDebug();
  }

  function escapeHtml(v) {
    return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  /* ---------- events ---------- */
  function bind() {
    el.board.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("resize", measure);

    el.newGameBtn.addEventListener("click", newGame);
    el.decSize.addEventListener("click", function () { changeSize(state.boardSize - 1); });
    el.incSize.addEventListener("click", function () { changeSize(state.boardSize + 1); });
    el.menuBtn.addEventListener("click", function () { el.panel.hidden = !el.panel.hidden; });

    el.playerSelect.addEventListener("change", function (e) {
      var v = e.target.value;
      if (v === "__add__") { el.panel.hidden = false; el.newName.focus(); renderPlayers(); return; }
      state.activeUserId = v || null; save(); renderPlayers(); updateStats(); renderLeaderboard();
    });
    el.addPlayerBtn.addEventListener("click", addPlayer);
    el.newName.addEventListener("keydown", function (e) { if (e.key === "Enter") addPlayer(); });
    el.audioTip.addEventListener("touchend", handleAudioTipActivate);
    el.audioTip.addEventListener("pointerup", handleAudioTipActivate);
    el.audioTip.addEventListener("click", handleAudioTipActivate);
    el.audioTestBtn.addEventListener("click", function () {
      setDiag("event", "debug test click");
      ensureAudio({ preview: true }).then(function (ok) {
        if (!ok) setDiag("play", "test failed");
      });
    });

    if (window.matchMedia) {
      var mm = window.matchMedia("(prefers-color-scheme: dark)");
      var h = function () { if (state.appearance === "system") applyTheme(); };
      mm.addEventListener ? mm.addEventListener("change", h) : mm.addListener(h);
      var coarse = window.matchMedia("(pointer: coarse)");
      if (coarse.addEventListener) coarse.addEventListener("change", renderAudioTip);
      else if (coarse.addListener) coarse.addListener(renderAudioTip);
    }
  }
  function addPlayer() {
    var name = String(el.newName.value || "").trim().slice(0, 16);
    if (!name) return;
    var existing = state.users.filter(function (u) { return u.name.toLowerCase() === name.toLowerCase(); })[0];
    if (existing) { state.activeUserId = existing.id; }
    else { var u = { id: makeId(), name: name, bestScores: {} }; state.users.push(u); state.activeUserId = u.id; }
    el.newName.value = "";
    save();
    renderPlayers(); updateStats(); renderLeaderboard();
  }

  /* ---------- init ---------- */
  function init() {
    el = {
      app: document.getElementById("app"),
      board: document.getElementById("board"),
      boardWrap: document.getElementById("boardWrap"),
      steps: document.getElementById("steps"),
      best: document.getElementById("best"),
      bestLabel: document.getElementById("bestLabel"),
      progress: document.getElementById("progress"),
      sizeLabel: document.getElementById("sizeLabel"),
      lbSize: document.getElementById("lbSize"),
      playerSelect: document.getElementById("playerSelect"),
      menuBtn: document.getElementById("menuBtn"),
      panel: document.getElementById("panel"),
      leaderboard: document.getElementById("leaderboard"),
      newName: document.getElementById("newName"),
      addPlayerBtn: document.getElementById("addPlayerBtn"),
      newGameBtn: document.getElementById("newGameBtn"),
      decSize: document.getElementById("decSize"),
      incSize: document.getElementById("incSize"),
      langSeg: document.getElementById("langSeg"),
      apprSeg: document.getElementById("apprSeg"),
      soundSeg: document.getElementById("soundSeg"),
      audioTip: document.getElementById("audioTip"),
      audioDebug: document.getElementById("audioDebug"),
      audioTestBtn: document.getElementById("audioTestBtn"),
      caption: document.getElementById("caption"),
      confetti: document.getElementById("confetti"),
      mediaBin: document.getElementById("mediaBin"),
      audioUnlock: document.getElementById("audioUnlock"),
      audioBlip: document.getElementById("audioBlip"),
      audioWin: document.getElementById("audioWin"),
      diagEnv: document.getElementById("diagEnv"),
      diagUnlocked: document.getElementById("diagUnlocked"),
      diagTip: document.getElementById("diagTip"),
      diagWebAudio: document.getElementById("diagWebAudio"),
      diagHtmlAudio: document.getElementById("diagHtmlAudio"),
      diagBridge: document.getElementById("diagBridge"),
      diagEvent: document.getElementById("diagEvent"),
      diagAction: document.getElementById("diagAction"),
      diagPlay: document.getElementById("diagPlay"),
      diagError: document.getElementById("diagError"),
    };
    load();
    setDiag("env", detectAudioEnv());
    bindAudioUnlock();
    applyTheme();
    bind();
    renderChrome();
    buildBoard();
    measure();
    updateStats();
    renderAudioTip();
    [el.audioUnlock, el.audioBlip, el.audioWin].forEach(function (audio) {
      if (!audio) return;
      audio.addEventListener("canplay", function () {
        setDiag("htmlAudio", audio.id + " canplay rs=" + audio.readyState);
      });
      audio.addEventListener("play", function () {
        setDiag("play", audio.id + " play");
      });
      audio.addEventListener("error", function () {
        var mediaError = audio.error;
        setDiag("error", audio.id + " error " + (mediaError ? mediaError.code : "unknown"));
      });
    });
    renderAudioDebug();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
