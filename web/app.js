// Адрес вашего Worker. Локально: http://localhost:8787
const API_URL = "http://localhost:8787/api/council";

const $ = (id) => document.getElementById(id);
let t = {};
let languages = [];
let apps = [];
const MAX_URL_PROMPT = 1800; // длинные тексты в адрес не кладём, только в буфер

async function loadLang(code) {
  const meta = languages.find((l) => l.code === code);
  let res = await fetch(`i18n/${code}.json`);
  if (!res.ok) res = await fetch("i18n/en.json"); // язык ещё не переведён: показываем английский
  t = await res.json();
  document.documentElement.lang = code;
  document.documentElement.dir = meta && meta.rtl ? "rtl" : "ltr";
  $("title").textContent = t.title;
  $("tagline").textContent = t.tagline;
  $("taskLabel").textContent = t.taskLabel;
  $("task").placeholder = t.taskPlaceholder;
  $("run").textContent = t.run;
  $("disclaimer").textContent = t.disclaimer;
  $("openIn").textContent = t.openIn;
  $("copyOpen").textContent = t.copyOpen;
  $("yourPrompt").textContent = t.yourPrompt;
  try { localStorage.setItem("lang", code); } catch {}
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
    const s = document.createElement("summary");
    s.textContent = t.answers;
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

function buildPrompt() {
  const task = $("task").value.trim();
  return task ? t.promptTemplate.replace("{task}", task) : "";
}

// Работает с аккаунтом самого человека: ничего не отправляем на наш сервер.
function copyAndOpen() {
  const text = buildPrompt();
  if (!text) { $("status").textContent = t.emptyTask; return; }
  $("prompt").value = text;
  const app = apps.find((x) => x.id === $("appSel").value) || apps[0];
  const q = encodeURIComponent(text);
  const canPrefill = app.prefillUrl && q.length <= MAX_URL_PROMPT;
  const url = canPrefill ? app.prefillUrl.replace("{q}", q) : app.url;
  // Копируем и открываем в одном нажатии: иначе браузер может заблокировать окно.
  const copying = navigator.clipboard && navigator.clipboard.writeText
    ? navigator.clipboard.writeText(text) : Promise.reject(new Error("no clipboard"));
  const win = window.open(url, "_blank");
  if (win) { try { win.opener = null; } catch {} }
  copying.then(
    () => { $("status").textContent = win ? t.copied : t.popupBlocked; },
    () => { $("status").textContent = t.copyFailed; $("prompt").select(); }
  );
}

async function run() {
  const task = $("task").value.trim();
  if (!task) return;
  $("run").disabled = true;
  $("run").textContent = t.running;
  $("out").textContent = "";
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task, language: document.documentElement.lang }),
    });
    if (res.status === 429) throw new Error(t.tooMany);
    if (!res.ok) throw new Error(t.error);
    show(await res.json());
  } catch (e) {
    $("out").textContent = e.message || t.error;
  } finally {
    $("run").disabled = false;
    $("run").textContent = t.run;
  }
}

(async function init() {
  languages = await (await fetch("languages.json")).json();
  const sel = $("lang");
  languages.forEach((l) => {
    const o = document.createElement("option");
    o.value = l.code;
    o.textContent = l.name;
    sel.append(o);
  });
  let saved = "en";
  try { saved = localStorage.getItem("lang") || (navigator.language || "en").slice(0, 2); } catch {}
  if (!languages.some((l) => l.code === saved)) saved = "en";
  sel.value = saved;
  sel.addEventListener("change", () => loadLang(sel.value));
  apps = await (await fetch("apps.json")).json();
  apps.forEach((x) => {
    const o = document.createElement("option");
    o.value = x.id;
    o.textContent = x.name;
    $("appSel").append(o);
  });
  $("copyOpen").addEventListener("click", copyAndOpen);
  $("run").addEventListener("click", run);
  await loadLang(saved);
})();
