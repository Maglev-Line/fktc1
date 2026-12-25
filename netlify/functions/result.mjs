import { getStore } from "@netlify/blobs";

const STORE_NAME = "crazy-fill";
const KEY = "final";
const WORD_COUNT = 19;

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function getResultStore() {
  return getStore({ name: STORE_NAME, consistency: "strong" });
}

function cleanAnswers(value) {
  if (!Array.isArray(value) || value.length !== WORD_COUNT) return null;
  const out = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    const word = item.replace(/\s+/g, " ").trim().slice(0, 24);
    if (!word) return null;
    out.push(word);
  }
  return out;
}

export default async (req) => {
  const store = getResultStore();

  if (req.method === "GET") {
    const data = await store.get(KEY, { type: "json" });
    const answers = data ? cleanAnswers(data.answers) : null;
    return json({ answers, updatedAt: answers && data.updatedAt ? data.updatedAt : null });
  }

  if (req.method === "POST") {
    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "invalid JSON body" }, 400);
    }
    const answers = cleanAnswers(body && body.answers);
    if (!answers) return json({ error: `answers must be ${WORD_COUNT} non-empty strings` }, 400);

    const updatedAt = new Date().toISOString();
    await store.setJSON(KEY, { answers, updatedAt });
    return json({ answers, updatedAt });
  }

  if (req.method === "DELETE") {
    await store.delete(KEY);
    return json({ answers: null, updatedAt: null });
  }

  return json({ error: "method not allowed" }, 405);
};

export const config = {
  path: "/api/result"
};