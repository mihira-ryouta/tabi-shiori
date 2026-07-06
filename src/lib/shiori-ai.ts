// しおりAI = information organizer (NOT a chat partner). It does not do small
// talk. Its one job here: turn a place candidate that actually exists on the
// map into a SHORT, factual info card — most importantly the per-person cost.

export type PlaceCard = {
  kind: "place_info";
  name: string;
  emoji?: string;
  perPerson?: string; // 1人あたりの目安金額(表示用) — the headline number
  perPersonYen?: number; // 同じ金額の円換算(合計目安の計算用)
  hours?: string;
  oneLine: string; // one short highlight
  totalSoFarYen?: number; // ここまで出た候補の合計目安(1人あたり、呼び出し側が付与)
};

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

/**
 * Build a concise info card for a VERIFIED place (already geocoded, so we know
 * it exists on the map). `place.address` / `priceLevel` come from the Places
 * lookup; Gemini fills the per-person estimate and a one-liner. Returns null if
 * no LLM is configured (caller then skips the card).
 */
export async function placeCard(place: {
  name: string;
  address?: string;
  rating?: number;
  priceLevel?: string;
}): Promise<PlaceCard | null> {
  const cfg = geminiConfig();
  const base: PlaceCard = {
    kind: "place_info",
    name: place.name,
    oneLine: "",
  };
  if (!cfg) return null;

  try {
    const { GoogleGenAI, Type } = await import("@google/genai");
    const ai = new GoogleGenAI(cfg);
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const res = await ai.models.generateContent({
      model,
      contents:
        `場所: ${place.name}\n` +
        (place.address ? `住所: ${place.address}\n` : "") +
        (place.priceLevel ? `価格帯(Google): ${place.priceLevel}\n` : ""),
      config: {
        systemInstruction:
          "旅行の場所候補について、簡潔な情報カードを作る。雑談や前置きは一切しない。" +
          "perPerson には『1人あたりの目安金額』を必ず短く入れる(例:『大人 約600円』『無料』『1人 3,000〜5,000円』)。" +
          "perPersonYen には perPerson と同じ金額を円の整数目安で入れる(例:『無料』→0、『1人 3,000〜5,000円』→4000のように幅の中間値)。" +
          "hours は営業時間(分かる範囲、無ければ省略)。" +
          "oneLine はその場所の魅力を20文字前後で1つだけ。emoji はその場所に合う絵文字1つ。" +
          "全体で読むのに5秒で済む短さにする。",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            emoji: { type: Type.STRING, nullable: true },
            perPerson: { type: Type.STRING },
            perPersonYen: { type: Type.INTEGER },
            hours: { type: Type.STRING, nullable: true },
            oneLine: { type: Type.STRING },
          },
          required: ["perPerson", "perPersonYen", "oneLine"],
        },
      },
    });
    const text = res.text;
    if (!text) return base;
    const p = JSON.parse(text) as Partial<PlaceCard>;
    return {
      ...base,
      emoji: p.emoji || "📍",
      perPerson: p.perPerson,
      perPersonYen: typeof p.perPersonYen === "number" ? p.perPersonYen : undefined,
      hours: p.hours || undefined,
      oneLine: p.oneLine || "",
    };
  } catch (e) {
    console.error("[placeCard] failed:", e);
    return null;
  }
}
