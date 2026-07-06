// Conversational helper for onboarding: chat with the user to draw out their
// travel "considerations" (health, diet, mobility, budget…) and distill them
// into short tags. Uses Gemini (Vertex/ADC or API key); degrades gracefully to
// a canned reply that just stores the raw message when no LLM is configured.

export type ChatTurn = { role: "user" | "assistant"; content: string };

function geminiConfig():
  | { vertexai: true; project: string; location: string }
  | { apiKey: string }
  | null {
  if (process.env.GOOGLE_CLOUD_PROJECT) {
    return {
      vertexai: true,
      project: process.env.GOOGLE_CLOUD_PROJECT,
      location: process.env.GOOGLE_CLOUD_LOCATION || "us-central1",
    };
  }
  if (process.env.GEMINI_API_KEY) return { apiKey: process.env.GEMINI_API_KEY };
  return null;
}

export async function distillConsiderations(
  history: ChatTurn[],
  message: string,
): Promise<{ reply: string; considerations: string[]; summary: string }> {
  const cfg = geminiConfig();
  if (!cfg) {
    // No LLM: acknowledge and keep the user's own words as a consideration.
    const words = [
      ...history.filter((h) => h.role === "user").map((h) => h.content),
      message,
    ]
      .map((s) => s.trim())
      .filter(Boolean);
    return {
      reply: "教えてくれてありがとう！ほかにも気になることがあれば書いてね。",
      considerations: message.trim() ? [message.trim().slice(0, 40)] : [],
      summary: words.join("。"),
    };
  }
  try {
    const { GoogleGenAI, Type } = await import("@google/genai");
    const ai = new GoogleGenAI(cfg);
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const transcript = [...history, { role: "user" as const, content: message }]
      .map((t) => `${t.role === "user" ? "本人" : "アシスタント"}: ${t.content}`)
      .join("\n");

    const res = await ai.models.generateContent({
      model,
      contents: transcript,
      config: {
        systemInstruction:
          "あなたは旅行の幹事アシスタント。ユーザーの『固定的な好み・体質』をヒアリングする。" +
          "重要ルール:" +
          "(1) 一度の reply では【具体的な質問を1つだけ】する。抽象的・漠然とした質問は禁止。" +
          "(2) 予算や日程など『旅行ごとに変わるもの』は聞かない。その人にほぼ固定の好み/体質を聞く。" +
          "(3) 具体例を出して答えやすくする。例: 『好きな食べ物は？(例: ラーメン/寿司/スイーツ)』" +
          "『苦手な食べ物やアレルギーはある？(例: 生もの/辛いもの/甲殻類)』" +
          "『歩くのは速い方？のんびり派？』『朝型？夜型？』『乗り物酔いはしやすい？』" +
          "『人混みは平気？』など。" +
          "(4) 直前の回答に短く共感してから、まだ聞いていない話題を1つ選んで質問する。同じ話題を繰り返さない。" +
          "reply は2文以内。" +
          "considerations には会話全体から判明した固定的な配慮事項を短い日本語タグ(各15文字以内)の配列で入れる。" +
          "summary には、それらを丁寧な自然文で1〜3文にまとめた紹介文を入れる" +
          "(例:『辛いものが苦手で、生ものアレルギーがあります。歩くのはゆっくり派です。』)。" +
          "判明していなければ considerations は空配列、summary は空文字。憶測で埋めない。",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            considerations: { type: Type.ARRAY, items: { type: Type.STRING } },
            summary: { type: Type.STRING },
          },
          required: ["reply", "considerations", "summary"],
        },
      },
    });
    const text = res.text;
    if (!text) throw new Error("empty response");
    const parsed = JSON.parse(text) as {
      reply?: string;
      considerations?: string[];
      summary?: string;
    };
    return {
      reply: parsed.reply?.trim() || "ありがとう！ほかにもあれば教えてね。",
      considerations: (parsed.considerations ?? [])
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, 8),
      summary: parsed.summary?.trim() ?? "",
    };
  } catch (e) {
    console.error("[distillConsiderations] failed:", e);
    return {
      reply: "メモしたよ。ほかにも気になることがあれば教えてね。",
      considerations: message.trim() ? [message.trim().slice(0, 40)] : [],
      summary: message.trim(),
    };
  }
}
