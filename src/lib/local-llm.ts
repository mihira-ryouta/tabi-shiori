import "server-only";

// Local LLM (Ollama) used as a ZERO-TOKEN judge. In one pass it decides
// (1) whether a chat message is trip-planning relevant, and (2) whether the
// speaker revealed a personal preference (food/mobility/budget/etc.) so the
// AI can learn each person's travel style from the conversation itself —
// instead of asking them to fill in a free-text field.

const OLLAMA_URL = process.env.OLLAMA_URL || "http://localhost:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:3b";

const SYSTEM =
  "旅行グループのチャット発言を分析する。" +
  "(1) 旅行の計画に使える具体情報(行き先/スポット/地名/観光/日程/予算/交通/人数/好み)が含まれれば actionable=true、純粋な雑談だけなら false。" +
  "(2) 発言者“自身”の好み・苦手・要望(例:海が好き/辛いの苦手/歩くの苦手/早起き無理/予算を抑えたい/温泉に入りたい)が読み取れれば preference にその短い日本語タグ(15文字以内)を入れる。なければ null。" +
  'JSONのみ返す: {"actionable": true/false, "preference": "..."|null}';

export type Judgement = { actionable: boolean; preference: string | null };

/**
 * Returns { actionable, preference } from the local model, or null if Ollama
 * is unreachable (caller should fall back).
 */
export async function localJudge(message: string): Promise<Judgement | null> {
  try {
    const res = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        format: "json",
        options: { temperature: 0 },
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: message.slice(0, 1000) },
        ],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { message?: { content?: string } };
    if (!data.message?.content) return null;
    const parsed = JSON.parse(data.message.content) as {
      actionable?: boolean;
      preference?: string | null;
    };
    return {
      actionable: !!parsed.actionable,
      preference:
        typeof parsed.preference === "string" && parsed.preference.trim()
          ? parsed.preference.trim()
          : null,
    };
  } catch {
    return null; // Ollama not running / timed out
  }
}
