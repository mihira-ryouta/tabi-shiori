import "server-only";

// Confidence-gated place identification for content the AI itself has to
// interpret (a pasted link's caption, a photo) rather than content a human
// typed directly. The failure mode that matters most here is confidently
// naming the WRONG place — so both paths default to "say nothing" unless the
// evidence is unambiguous. Silence is the safe fallback, not a wrong guess.

export type PlaceIdentification = { name: string };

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

const GUARD =
  "誤ったお店・場所の情報を伝えることが最悪の結果で、わからなければ何も答えない方がずっと良い。" +
  "identified=true にしてよいのは、具体的な店名・施設名・ランドマーク名が明確な根拠から一意に特定でき、" +
  "他の場所と取り違えようがない場合だけ。一般的な料理・活動・風景・曖昧な建物、" +
  "根拠が弱い、複数の候補があり得る、少しでも自信が持てない場合は必ず identified=false にする。";

async function runIdentification(
  contents: string | import("@google/genai").Content[],
  extraInstruction: string,
): Promise<PlaceIdentification | null> {
  const cfg = geminiConfig();
  if (!cfg) return null;
  try {
    const { GoogleGenAI, Type } = await import("@google/genai");
    const ai = new GoogleGenAI(cfg);
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const res = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: `${extraInstruction} ${GUARD}`,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            identified: { type: Type.BOOLEAN },
            name: { type: Type.STRING, nullable: true },
          },
          required: ["identified"],
        },
      },
    });
    const text = res.text;
    if (!text) return null;
    const p = JSON.parse(text) as { identified?: boolean; name?: string | null };
    if (!p.identified || !p.name?.trim()) return null;
    return { name: p.name.trim() };
  } catch (e) {
    console.error("[identify] failed:", e);
    return null;
  }
}

/** Identify a specific real place from a link's title/caption text, if unambiguous. */
export async function identifyPlaceFromText(
  evidence: string,
): Promise<PlaceIdentification | null> {
  if (!evidence.trim()) return null;
  return runIdentification(
    `SNS投稿などのタイトル・説明文: 「${evidence.slice(0, 800)}」`,
    "このテキストが一意に特定できる実在のスポット(店舗/施設/ランドマーク)を明示しているか判定して。" +
      "identified=trueの場合、name に検索可能な具体的名称を入れる。",
  );
}

/** Identify a specific real place visible in a photo, if unambiguous. */
export async function identifyPlaceFromImage(
  imageUrl: string,
): Promise<PlaceIdentification | null> {
  let bytes: ArrayBuffer;
  let mimeType: string;
  try {
    const res = await fetch(imageUrl, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    mimeType = res.headers.get("content-type") || "image/jpeg";
    if (!mimeType.startsWith("image/")) return null;
    bytes = await res.arrayBuffer();
    if (bytes.byteLength > 8_000_000) return null; // safety cap
  } catch {
    return null;
  }
  const base64 = Buffer.from(bytes).toString("base64");
  return runIdentification(
    [
      {
        role: "user",
        parts: [
          {
            text: "この画像に写っている場所を、店名・看板・ロゴなどの視覚的根拠から特定できるか判定して。identified=trueの場合、name に検索可能な具体的名称を入れる。",
          },
          { inlineData: { mimeType, data: base64 } },
        ],
      },
    ],
    "画像から場所を特定するタスク。",
  );
}
