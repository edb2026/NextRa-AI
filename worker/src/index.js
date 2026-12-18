// NEXTRA AI — Council (заготовка). Три стадии: ответы моделей -> взаимная оценка -> итог председателя.
// Все три провайдера говорят на OpenAI-совместимом API, поэтому вызов один и тот же.

const PROVIDERS = {
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    keyVar: "GEMINI_API_KEY",
  },
  groq: {
    url: "https://api.groq.com/openai/v1/chat/completions",
    keyVar: "GROQ_API_KEY",
  },
  openrouter: {
    url: "https://openrouter.ai/api/v1/chat/completions",
    keyVar: "OPENROUTER_API_KEY",
  },
};

const MAX_TASK_CHARS = 4000;
const TIMEOUT_MS = 40000;
const LIMIT_PER_MINUTE = 5;
const hits = new Map(); // заглушка: у каждого экземпляра Worker своя память. Заменить на Cloudflare KV.

function cors(env) {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  };
}

function json(env, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors(env) },
  });
}

function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 60000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > LIMIT_PER_MINUTE;
}

async function callModel(env, spec, messages) {
  const p = PROVIDERS[spec.provider];
  if (!p) throw new Error("unknown provider " + spec.provider);
  const key = env[p.keyVar];
  if (!key) throw new Error("missing key " + p.keyVar);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(p.url, {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({ model: spec.model, messages, temperature: 0.4 }),
    });
    if (!res.ok) throw new Error(spec.provider + " HTTP " + res.status);
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error(spec.provider + " empty answer");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function parseJson(text) {
  try {
    const m = text.match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : null;
  } catch {
    return null;
  }
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function runCouncil(env, task, language) {
  const members = JSON.parse(env.COUNCIL_MODELS);
  const chairman = JSON.parse(env.CHAIRMAN_MODEL);
  const langRule = `Answer in the language with code "${language}".`;

  // Этап 1: независимые ответы
  const stage1Raw = await Promise.allSettled(
    members.map((m) =>
      callModel(env, m, [
        { role: "system", content: "You are an experienced advisor to small-business owners. Be concrete and honest about uncertainty. " + langRule },
        { role: "user", content: task },
      ])
    )
  );
  const answers = stage1Raw
    .map((r, i) => (r.status === "fulfilled" ? { id: i, model: members[i], text: r.value } : null))
    .filter(Boolean);
  const failed = stage1Raw.length - answers.length;

  if (answers.length === 0) throw new Error("no model answered");
  if (answers.length === 1) {
    return { answers, reviews: [], final: answers[0].text, agreement: "unknown", note: "only one model answered", failed };
  }

  // Этап 2: анонимная взаимная оценка (метки A, B, C... перемешаны)
  const labels = shuffle(answers).map((a, i) => ({ label: String.fromCharCode(65 + i), ...a }));
  const bundle = labels.map((l) => `### Answer ${l.label}\n${l.text}`).join("\n\n");
  const reviewPrompt = `Task:\n${task}\n\nAnswers:\n${bundle}\n\nRank the answers from best to worst and list concrete points where they disagree. Reply ONLY with JSON: {"ranking":["A","B"],"disagreements":["..."]}`;
  const reviewsRaw = await Promise.allSettled(
    answers.map((a) => callModel(env, a.model, [{ role: "user", content: reviewPrompt }]))
  );
  const reviews = reviewsRaw
    .map((r) => (r.status === "fulfilled" ? parseJson(r.value) : null))
    .filter(Boolean);

  // Этап 3: председатель собирает итог
  const chairPrompt = `You are the chairman of an AI council. ${langRule}
Task:\n${task}\n\nCouncil answers:\n${bundle}\n\nPeer reviews (JSON):\n${JSON.stringify(reviews)}\n\nWrite the final result with these sections:
1. Answer — the best combined answer, ready to use.
2. Agreement — one of: high, medium, low, with one sentence why.
3. Where models disagree — short bullet list.
4. What to verify yourself — short bullet list.
Do not invent facts. If something is uncertain, say so.`;
  const final = await callModel(env, chairman, [{ role: "user", content: chairPrompt }]);

  return { answers: labels.map(({ label, text }) => ({ label, text })), reviews, final, failed };
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors(env) });
    const url = new URL(request.url);
    if (url.pathname !== "/api/council" || request.method !== "POST") {
      return json(env, { error: "not found" }, 404);
    }
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (rateLimited(ip)) return json(env, { error: "too many requests" }, 429);

    let body;
    try {
      body = await request.json();
    } catch {
      return json(env, { error: "bad json" }, 400);
    }
    const task = String(body.task || "").trim();
    const language = String(body.language || "en").slice(0, 8);
    if (!task || task.length > MAX_TASK_CHARS) return json(env, { error: "task is empty or too long" }, 400);

    try {
      return json(env, await runCouncil(env, task, language));
    } catch (e) {
      return json(env, { error: "council failed", detail: String(e.message || e) }, 502);
    }
  },
};
