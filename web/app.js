// Адрес вашего Worker. Локально: http://localhost:8787
const API_URL = "http://localhost:8787/api/council";
const MAX_URL_PROMPT = 1800; // длинные тексты в адрес не кладём, только в буфер

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

let base = {};      // английский, запасной вариант для непереведённых строк
let t = {};         // выбранный язык
let languages = [];
let catalog = null;
let cat = "business";

function tr(path) {
  const get = (o) => path.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
  const v = get(t);
  return v != null ? v : (get(base) != null ? get(base) : path);
}

function applyI18n() {
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = tr(el.dataset.i18n); });
  $("title").textContent = tr("title");
  $("tagline").textContent = tr("tagline");
  $("disclaimer").textContent = tr("disclaimer") + " " + tr("independent");
  const name = store.get("name");
  $("greeting").textContent = name ? tr("greeting").replace("{name}", name) : tr("greetingAnon");
  renderGoals();
  renderCats();
  renderApps();
  refreshPrompt();
  renderLevelHeading();
}

async function loadLang(code) {
  const meta = languages.find((l) => l.code === code);
  let res = await fetch(`i18n/${code}.json`);
  t = res.ok ? await res.json() : base; // язык ещё не переведён: показываем английский
  document.documentElement.lang = code;
  document.documentElement.dir = meta && meta.rtl ? "rtl" : "ltr";
  store.set("lang", code);
  applyI18n();
}

function renderGoals() {
  const sel = $("obGoal");
  const cur = sel.value || store.get("goal") || "business";
  sel.innerHTML = "";
  ["home", "work", "study", "business"].forEach((g) => {
    const o = document.createElement("option");
    o.value = g; o.textContent = tr("goals." + g); sel.append(o);
  });
  sel.value = cur;
}

function renderCats() {
  const box = $("cats");
  box.innerHTML = "";
  catalog.categories.forEach((c) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = tr(`cat.${c.id}.name`);
    b.setAttribute("aria-pressed", String(c.id === cat));
    b.addEventListener("click", () => { cat = c.id; store.set("cat", cat); renderCats(); renderApps(); refreshPrompt(); });
    box.append(b);
  });
  const c = catalog.categories.find((x) => x.id === cat);
  $("catNote").textContent = c && c.varies ? tr("variesNote") : "";
  $("task").placeholder = tr(`cat.${cat}.ph`);
}

function currentApps() {
  const c = catalog.categories.find((x) => x.id === cat);
  return c.apps.map((id) => catalog.apps.find((a) => a.id === id)).filter(Boolean);
}

function renderApps() {
  const sel = $("appSel");
  const keep = sel.value || store.get("app");
  sel.innerHTML = "";
  currentApps().forEach((a) => {
    const o = document.createElement("option");
    o.value = a.id; o.textContent = a.name; sel.append(o);
  });
  if (keep && currentApps().some((a) => a.id === keep)) sel.value = keep;
  showTips();
}

function showTips() {
  // Показываем только подсказки, помеченные verified:true (проверенные по живому приложению).
  const shown = catalog.tips
    .filter((x) => x.verified && x.category === cat && x.app === $("appSel").value)
    .map((x) => tr(x.key));
  $("tips").textContent = shown.join(" ");
}

function buildPrompt() {
  const task = $("task").value.trim();
  if (!task) return "";
  const lines = [];
  const goal = store.get("goal");
  const biz = store.get("biz");
  if (goal) lines.push(tr("ctx.goal").replace("{goal}", tr("goals." + goal).toLowerCase()));
  if (biz) lines.push(tr("ctx.business").replace("{b}", biz));
  const body = tr(`cat.${cat}.prompt`).replace("{task}", task);
  return (lines.length ? lines.join("\n") + "\n\n" : "") + body;
}

function refreshPrompt() { $("prompt").value = buildPrompt(); }

// Работает с аккаунтом самого человека: ничего не отправляем на наш сервер.
function copyAndOpen(webOnly) {
  const text = buildPrompt();
  if (!text) { $("status").textContent = tr("emptyTask"); return; }
  $("prompt").value = text;
  const app = currentApps().find((x) => x.id === $("appSel").value) || currentApps()[0];
  store.set("app", app.id);
  const q = encodeURIComponent(text);
  const usePrefill = !webOnly && app.prefillUrl && q.length <= MAX_URL_PROMPT;
  const url = usePrefill ? app.prefillUrl.replace("{q}", q) : app.url;
  // Копируем и открываем в одном нажатии: иначе браузер может заблокировать окно.
  const copying = navigator.clipboard && navigator.clipboard.writeText
    ? navigator.clipboard.writeText(text) : Promise.reject(new Error("no clipboard"));
  const win = window.open(url, "_blank");
  if (win) { try { win.opener = null; } catch {} }
  copying.then(
    () => { $("status").textContent = win ? tr("copied") : tr("popupBlocked"); },
    () => { $("status").textContent = tr("copyFailed"); $("promptBox").open = true; $("prompt").select(); }
  );
}

function show(data) {
  const out = $("out");
  out.innerHTML = "";
  const card = document.createElement("div");
  card.className = "card";
  card.textContent = data.final;
  out.append(card);
  if (data.answers && data.answers.length) {
    const d = document.createElement("details");
    d.className = "more";
    const s = document.createElement("summary");
    s.textContent = tr("answers");
    d.append(s);
    data.answers.forEach((a) => {
      const p = document.createElement("div");
      p.className = "card";
      p.textContent = (a.label ? a.label + ": " : "") + a.text;
      d.append(p);
    });
    out.append(d);
  }
}

async function runCouncil() {
  const task = buildPrompt() || $("task").value.trim();
  if (!task) { $("out").textContent = tr("emptyTask"); return; }
  $("run").disabled = true;
  $("run").textContent = tr("running");
  $("out").textContent = "";
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task, language: document.documentElement.lang }),
    });
    if (res.status === 429) throw new Error(tr("tooMany"));
    if (!res.ok) throw new Error(tr("error"));
    show(await res.json());
  } catch (e) {
    $("out").textContent = e.message || tr("error");
  } finally {
    $("run").disabled = false;
    $("run").textContent = tr("run");
  }
}

// ---- Тест уровня: 3 вопроса, 0–2 балла каждый ----
function renderLevelHeading() {
  const q = $("quiz");
  if (q.hidden) return;
  openQuiz();
}

function openQuiz() {
  const q = $("quiz");
  q.hidden = false;
  q.innerHTML = "";
  const h = document.createElement("strong");
  h.textContent = tr("level.title");
  q.append(h);
  ["1", "2", "3"].forEach((n) => {
    const fs = document.createElement("fieldset");
    fs.style.cssText = "border:0;padding:0;margin:12px 0 0";
    const lg = document.createElement("legend");
    lg.textContent = tr("level.q" + n);
    lg.style.padding = "0";
    fs.append(lg);
    tr("level.a" + n).forEach((label, i) => {
      const l = document.createElement("label");
      l.style.cssText = "display:flex;gap:8px;align-items:center;margin:4px 0";
      const r = document.createElement("input");
      r.type = "radio"; r.name = "q" + n; r.value = String(i);
      l.append(r, document.createTextNode(label));
      fs.append(l);
    });
    q.append(fs);
  });
  const b = document.createElement("button");
  b.className = "primary"; b.style.marginTop = "12px";
  b.textContent = tr("level.submit");
  const res = document.createElement("p");
  res.id = "levelResult"; res.setAttribute("role", "status");
  b.addEventListener("click", () => {
    const vals = ["1", "2", "3"].map((n) => document.querySelector(`input[name=q${n}]:checked`));
    if (vals.some((v) => !v)) { res.textContent = tr("level.pick"); return; }
    const score = vals.reduce((s, v) => s + Number(v.value), 0);
    const lvl = score <= 2 ? "beginner" : score <= 4 ? "advanced" : "pro";
    store.set("level", lvl);
    res.textContent = tr("level.names." + lvl) + ". " + tr("level.rec." + lvl);
  });
  q.append(b, res);
}

// ---- Знакомство: имя, цель, строка о бизнесе. Всё хранится только на устройстве ----
function finishOnboarding(save) {
  if (save) {
    store.set("name", $("obName").value.trim());
    store.set("goal", $("obGoal").value);
    store.set("biz", $("obBiz").value.trim());
  }
  store.set("onboarded", "1");
  $("onboard").hidden = true;
  applyI18n();
}

(async function init() {
  languages = await (await fetch("languages.json")).json();
  catalog = await (await fetch("catalog.json")).json();
  base = await (await fetch("i18n/en.json")).json();
  const sel = $("lang");
  languages.forEach((l) => {
    const o = document.createElement("option");
    o.value = l.code; o.textContent = l.name; sel.append(o);
  });
  // Главный язык английский: по умолчанию всегда он, другой язык только если человек выбрал его сам.
  let saved = store.get("lang") || "en";
  if (!languages.some((l) => l.code === saved)) saved = "en";
  sel.value = saved;
  const savedCat = store.get("cat");
  if (savedCat && catalog.categories.some((c) => c.id === savedCat)) cat = savedCat;

  sel.addEventListener("change", () => loadLang(sel.value));
  $("task").addEventListener("input", refreshPrompt);
  $("appSel").addEventListener("change", showTips);
  $("copyOpen").addEventListener("click", () => copyAndOpen(false));
  $("openWeb").addEventListener("click", () => copyAndOpen(true));
  $("run").addEventListener("click", runCouncil);
  $("levelBtn").addEventListener("click", openQuiz);
  $("obStart").addEventListener("click", () => finishOnboarding(true));
  $("obSkip").addEventListener("click", () => finishOnboarding(false));
  $("onboard").hidden = !!store.get("onboarded");

  await loadLang(saved);
})();
