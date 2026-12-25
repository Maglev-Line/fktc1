(function () {
  "use strict";

  // 19 个提示，顺序与 story.js 中的 {1} ~ {19} 一一对应
  var PROMPTS = [
    { label: "动词", hint: "比如：跳舞、偷吃" },
    { label: "数字", hint: "比如：3、100" },
    { label: "饮料", hint: "比如：可乐、奶茶" },
    { label: "形容词", hint: "比如：狡猾、闪亮" },
    { label: "名词", hint: "比如：橡皮、宇宙" },
    { label: "人物", hint: "比如：班主任、孙悟空" },
    { label: "身体部位", hint: "比如：膝盖、左耳朵" },
    { label: "水果", hint: "比如：榴莲、西瓜" },
    { label: "昆虫", hint: "比如：蚊子、屎壳郎" },
    { label: "地点", hint: "比如：操场、月球" },
    { label: "名词", hint: "比如：作业、梦想" },
    { label: "形容词", hint: "比如：尴尬、滚烫" },
    { label: "动物", hint: "比如：树懒、大熊猫" },
    { label: "节目", hint: "比如：相声、魔术、广场舞" },
    { label: "口味", hint: "比如：麻辣、草莓、咸" },
    { label: "职业", hint: "比如：程序员、魔术师" },
    { label: "动词", hint: "比如：狂奔、打哈欠" },
    { label: "乐器", hint: "比如：唢呐、钢琴" },
    { label: "歌曲", hint: "比如：《孤勇者》" }
  ];

  var BLANK_COLORS = 6;
  var ESC_MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  var API_URL = "/api/result";
  var POLL_MS = 4000;

  function $(id) { return document.getElementById(id); }

  var el = {
    screens: { form: $("screen-form"), result: $("screen-result") },
    formCancelRow: $("form-cancel-row"),
    syncWarning: $("sync-warning"),
    stepLabel: $("step-label"),
    progressBar: $("progress-bar"),
    progressTrack: document.querySelector(".progress-track"),
    form: $("word-form"),
    label: $("prompt-label"),
    hint: $("prompt-hint"),
    input: $("word-input"),
    prevBtn: $("btn-prev"),
    nextBtn: $("btn-next"),
    storyTitle: $("story-title"),
    storyBody: $("story-body"),
    pager: $("pager"),
    pageIndicator: $("page-indicator"),
    pagePrev: $("btn-page-prev"),
    pageNext: $("btn-page-next"),
    copyBtn: $("btn-copy"),
    editBtn: $("btn-edit"),
    restartBtn: $("btn-restart"),
    undoBtn: $("btn-undo"),
    cancelFinalBtn: $("btn-cancel-final"),
    unpublishResultBtn: $("btn-unpublish-result"),
    retryBtn: $("btn-retry"),
    cancelEditBtn: $("btn-cancel-edit"),
    unpublishFormBtn: $("btn-unpublish-form"),
    toast: $("toast"),
    confetti: $("confetti")
  };

  // "produce"：填词模式；"final"：展示云端已发布的最终结果
  var mode = "produce";
  // 最终结果页点「撤销最终结果」后为 true：重新填写，提交后覆盖云端结果
  var editingFinal = false;
  var finalAnswers = null;   // 云端已发布的答案
  var publishedKey = "null"; // 已同步版本标识，轮询时用来判断云端是否变化
  var apiAvailable = false;
  var syncFailed = false;
  var submitting = false;

  var answers = PROMPTS.map(function () { return ""; });
  var step = 0;
  var pages = [];
  var pageIndex = 0;
  var toastTimer = null;
  var confettiFrame = 0;

  function normalizeFinal(value) {
    if (!Array.isArray(value) || value.length !== PROMPTS.length) return null;
    var out = [];
    for (var i = 0; i < value.length; i++) {
      if (typeof value[i] !== "string") return null;
      var word = value[i].replace(/\s+/g, " ").trim();
      if (!word) return null;
      out.push(word);
    }
    return out;
  }

  function emptyAnswers() {
    return PROMPTS.map(function () { return ""; });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (ch) { return ESC_MAP[ch]; });
  }

  function showScreen(name) {
    Object.keys(el.screens).forEach(function (key) {
      el.screens[key].classList.toggle("active", key === name);
    });
    if (name !== "result") stopConfetti();
    window.scrollTo(0, 0);
  }

  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.classList.remove("show"); }, 2600);
  }

  // ---------- 云端接口 ----------

  function fetchRemote() {
    return fetch(API_URL, { cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function postRemote(list) {
    return fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: list })
    }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  function deleteRemote() {
    return fetch(API_URL, { method: "DELETE" }).then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  // ---------- 填词 ----------

  function filledCount() {
    return answers.filter(function (a) { return a !== ""; }).length;
  }

  function updateProgress() {
    var total = PROMPTS.length;
    var filled = filledCount();
    var pct = Math.round((filled / total) * 100);
    el.stepLabel.textContent = "第 " + (step + 1) + " / " + total + " 个词";
    el.progressBar.style.width = pct + "%";
    el.progressTrack.setAttribute("aria-valuenow", String(filled));
  }

  function updateFormUi() {
    el.formCancelRow.hidden = !(mode === "final" && editingFinal);
    el.syncWarning.hidden = apiAvailable;
  }

  function renderStep() {
    var prompt = PROMPTS[step];
    el.label.textContent = prompt.label;
    el.hint.textContent = prompt.hint;
    el.input.value = answers[step];
    el.input.placeholder = "请输入" + prompt.label;
    el.input.classList.remove("invalid");
    el.prevBtn.hidden = step === 0;
    el.prevBtn.disabled = step === 0;
    el.nextBtn.disabled = false;
    el.nextBtn.textContent = step === PROMPTS.length - 1 ? "发布结果 →" : "下一步 →";

    updateProgress();
    updateFormUi();

    el.input.focus();
    el.input.select();
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;

    var value = el.input.value.replace(/\s+/g, " ").trim();
    if (!value) {
      el.input.classList.add("invalid");
      el.input.focus();
      return;
    }

    answers[step] = value;
    if (step < PROMPTS.length - 1) {
      step += 1;
      renderStep();
    } else {
      publishAnswers();
    }
  }

  function setSubmitting(flag) {
    submitting = flag;
    el.nextBtn.disabled = flag;
    el.nextBtn.textContent = flag ? "发布中…" : (step === PROMPTS.length - 1 ? "发布结果 →" : "下一步 →");
  }

  function publishAnswers() {
    if (submitting) return;
    setSubmitting(true);

    postRemote(answers).then(function (data) {
      var saved = normalizeFinal(data && data.answers) || answers.slice();
      finalAnswers = saved;
      publishedKey = JSON.stringify(saved);
      mode = "final";
      editingFinal = false;
      syncFailed = false;
      apiAvailable = true;
      setSubmitting(false);
      showResult({ confetti: true });
      toast("已发布！所有人打开页面都能看到 ✓");
    }).catch(function () {
      setSubmitting(false);
      syncFailed = true;
      showResult({ confetti: true });
      toast("未连接云端，结果仅本机可见");
    });
  }

  // ---------- 故事生成 ----------

  function getParagraphs() {
    var story = window.STORY || {};
    if (Array.isArray(story.paragraphs)) return story.paragraphs;
    if (typeof story.text === "string") return story.text.split(/\n\s*\n/);
    if (typeof story.paragraphs === "string") return story.paragraphs.split(/\n\s*\n/);
    return [];
  }

  function renderParagraphHtml(text) {
    return escapeHtml(text).replace(/\{(\d+)\}/g, function (match, digits) {
      var idx = parseInt(digits, 10) - 1;
      if (idx < 0 || idx >= answers.length) return match;
      var cls = "c" + (idx % BLANK_COLORS);
      return '<span class="blank ' + cls + '">' + escapeHtml(answers[idx]) + "</span>";
    });
  }

  function buildPages() {
    pages = [];
    getParagraphs().forEach(function (para) {
      if (!String(para).trim()) return;
      pages.push(renderParagraphHtml(String(para)));
    });
  }

  function renderPage() {
    var total = pages.length;
    if (!total) {
      el.storyBody.innerHTML = "";
      el.pager.hidden = true;
      return;
    }
    if (pageIndex < 0) pageIndex = 0;
    if (pageIndex > total - 1) pageIndex = total - 1;

    el.storyBody.innerHTML = "<p>" + pages[pageIndex] + "</p>";
    el.pageIndicator.textContent = (pageIndex + 1) + " / " + total;
    el.pagePrev.disabled = pageIndex === 0;
    el.pageNext.disabled = pageIndex === total - 1;
    el.pager.hidden = total < 2;
  }

  function goPage(delta) {
    var next = pageIndex + delta;
    if (next < 0 || next >= pages.length) return;
    pageIndex = next;
    renderPage();
  }

  function updateResultUi() {
    var editable = mode === "produce" || editingFinal;
    el.editBtn.hidden = !editable;
    el.restartBtn.hidden = !editable;
    el.undoBtn.hidden = !(mode === "final" && !editingFinal);
    el.cancelFinalBtn.hidden = !(mode === "final" && editingFinal);
    el.unpublishResultBtn.hidden = !(mode === "final" && editingFinal);
    el.retryBtn.hidden = !syncFailed;
  }

  function showResult(opts) {
    opts = opts || {};
    var story = window.STORY || {};
    el.storyTitle.textContent = story.title || "疯狂填词";

    buildPages();
    pageIndex = opts.preservePage ? Math.min(pageIndex, Math.max(pages.length - 1, 0)) : 0;
    renderPage();
    updateResultUi();

    var wasResult = el.screens.result.classList.contains("active");
    showScreen("result");
    if (opts.confetti !== false && !wasResult) launchConfetti();
  }

  function buildPlainText() {
    var story = window.STORY || {};
    var body = getParagraphs().map(function (para) {
      return String(para).replace(/\{(\d+)\}/g, function (match, digits) {
        var idx = parseInt(digits, 10) - 1;
        if (idx < 0 || idx >= answers.length) return match;
        return "【" + answers[idx] + "】";
      });
    }).join("\n\n");
    return (story.title ? story.title + "\n\n" : "") + body + "\n\n—— 疯狂填词 · 元旦迎新晚会 2027";
  }

  function copyText(text, done) {
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      document.body.removeChild(ta);
      done(ok);
    }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
    } else {
      fallback();
    }
  }

  // ---------- 撤销 / 取消发布 ----------

  function enterEditFinal() {
    editingFinal = true;
    syncFailed = false;
    answers = finalAnswers.slice();
    step = 0;
    showScreen("form");
    renderStep();
    toast("已撤销最终结果：改完点「发布结果」即可覆盖，所有人将看到新结果");
  }

  function cancelEditFinal() {
    editingFinal = false;
    syncFailed = false;
    if (finalAnswers) answers = finalAnswers.slice();
    showResult({ confetti: false });
  }

  function unpublish() {
    if (!window.confirm("确定取消发布？所有访问者将回到填词页。")) return;

    deleteRemote().then(function () {
      finalAnswers = null;
      publishedKey = "null";
      mode = "produce";
      editingFinal = false;
      syncFailed = false;
      answers = emptyAnswers();
      step = 0;
      showScreen("form");
      renderStep();
      toast("已取消发布，所有人将看到填词页");
    }).catch(function () {
      toast("取消发布失败，请检查网络后重试");
    });
  }

  // ---------- 撒花 ----------

  function launchConfetti() {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var canvas = el.confetti;
    var ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) return;

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = window.innerWidth;
    var H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var colors = ["#ffd166", "#ff5d8f", "#4cc9f0", "#8be9c7", "#c8b6ff", "#ffb703"];
    var pieces = [];
    for (var i = 0; i < 140; i++) {
      pieces.push({
        x: Math.random() * W,
        y: -20 - Math.random() * H * 0.6,
        w: 6 + Math.random() * 7,
        h: 9 + Math.random() * 9,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 2 + Math.random() * 3.2,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.18,
        color: colors[(Math.random() * colors.length) | 0]
      });
    }

    if (confettiFrame) cancelAnimationFrame(confettiFrame);

    var start = performance.now();
    var duration = 4200;

    function frame(now) {
      var t = now - start;
      ctx.clearRect(0, 0, W, H);
      ctx.globalAlpha = t > duration - 800 ? Math.max(0, (duration - t) / 800) : 1;
      pieces.forEach(function (p) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.02;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      if (t < duration) {
        confettiFrame = requestAnimationFrame(frame);
      } else {
        confettiFrame = 0;
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, W, H);
      }
    }
    confettiFrame = requestAnimationFrame(frame);
  }

  function stopConfetti() {
    if (confettiFrame) {
      cancelAnimationFrame(confettiFrame);
      confettiFrame = 0;
    }
    var ctx = el.confetti.getContext && el.confetti.getContext("2d");
    if (ctx) ctx.clearRect(0, 0, el.confetti.width, el.confetti.height);
  }

  // ---------- 轮询：别人发布 / 取消发布时自动同步 ----------

  function hasLocalInput() {
    if (answers.some(function (a) { return a !== ""; })) return true;
    return el.input.value.trim() !== "";
  }

  function poll() {
    if (!apiAvailable || editingFinal || submitting) return;

    fetchRemote().then(function (data) {
      var remote = normalizeFinal(data && data.answers);
      var remoteKey = remote ? JSON.stringify(remote) : "null";
      if (remoteKey === publishedKey) return;

      var formActive = el.screens.form.classList.contains("active");
      if (remote) {
        // 正在填词时不要打断
        if (mode === "produce" && formActive && hasLocalInput()) return;

        var onResult = el.screens.result.classList.contains("active");
        finalAnswers = remote;
        publishedKey = remoteKey;
        mode = "final";
        answers = remote.slice();
        step = PROMPTS.length - 1;
        showResult({ preservePage: onResult, confetti: true });
        toast(onResult ? "最终结果已更新 ✓" : "最终结果已发布 ✓");
      } else {
        finalAnswers = null;
        publishedKey = "null";
        mode = "produce";
        if (onResultScreen()) {
          answers = emptyAnswers();
          step = 0;
          showScreen("form");
          renderStep();
          toast("最终结果已被取消发布");
        }
      }
    }).catch(function () {});
  }

  function onResultScreen() {
    return el.screens.result.classList.contains("active");
  }

  // ---------- 事件绑定 ----------

  el.form.addEventListener("submit", handleSubmit);

  el.input.addEventListener("input", function () {
    if (el.input.value.trim() !== "") el.input.classList.remove("invalid");
  });

  el.input.addEventListener("keydown", function (event) {
    // 中文输入法选词时的回车不触发提交
    if (event.key === "Enter" && event.isComposing) event.preventDefault();
  });

  el.prevBtn.addEventListener("click", function () {
    if (step > 0) {
      step -= 1;
      renderStep();
    }
  });

  el.copyBtn.addEventListener("click", function () {
    copyText(buildPlainText(), function (ok) {
      toast(ok ? "已复制到剪贴板 ✓" : "复制失败，请手动选择文字复制");
    });
  });

  el.editBtn.addEventListener("click", function () {
    step = PROMPTS.length - 1;
    showScreen("form");
    renderStep();
  });

  el.restartBtn.addEventListener("click", function () {
    answers = emptyAnswers();
    step = 0;
    syncFailed = false;
    showScreen("form");
    renderStep();
  });

  el.undoBtn.addEventListener("click", enterEditFinal);
  el.cancelFinalBtn.addEventListener("click", cancelEditFinal);
  el.cancelEditBtn.addEventListener("click", cancelEditFinal);
  el.unpublishResultBtn.addEventListener("click", unpublish);
  el.unpublishFormBtn.addEventListener("click", unpublish);
  el.retryBtn.addEventListener("click", publishAnswers);

  // 翻页：箭头按钮 + 键盘左右方向键
  el.pagePrev.addEventListener("click", function () { goPage(-1); });
  el.pageNext.addEventListener("click", function () { goPage(1); });

  document.addEventListener("keydown", function (event) {
    if (!el.screens.result.classList.contains("active")) return;
    if (event.key === "ArrowLeft") goPage(-1);
    if (event.key === "ArrowRight") goPage(1);
  });

  // ---------- 启动 ----------

  function init() {
    renderStep();

    fetchRemote().then(function (data) {
      apiAvailable = true;
      finalAnswers = normalizeFinal(data && data.answers);
      publishedKey = finalAnswers ? JSON.stringify(finalAnswers) : "null";

      if (finalAnswers) {
        mode = "final";
        answers = finalAnswers.slice();
        step = PROMPTS.length - 1;
        showResult({ confetti: true });
      } else {
        updateFormUi();
      }
    }).catch(function () {
      apiAvailable = false;
      updateFormUi();
    });

    setInterval(poll, POLL_MS);
  }

  init();
})();