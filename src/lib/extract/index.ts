// Extract "decision items" (things a travel group must decide) from chat.
//
// Uses Claude (claude-haiku-4-5) with a structured-output schema when
// ANTHROPIC_API_KEY is set; otherwise falls back to a lightweight heuristic so
// the app and tests work with no API key. Swapping in the LLM is just adding
// the env var — no code change.

export type DecisionType =
  | "place"
  | "date"
  | "budget"
  | "transport"
  | "other";

export type ExtractedOption = { label: string; meta?: Record<string, unknown> };
export type ExtractedItem = {
  type: DecisionType;
  title: string;
  options: ExtractedOption[];
};

export type ChatLine = { speaker: string; content: string };

const TYPES: DecisionType[] = [
  "place",
  "date",
  "budget",
  "transport",
  "other",
];

export type ExtractContext = { ageBands?: string[] };

// Build the optional age-band clause appended to the LLM system prompt.
// Empty/unset → no age wording (keeps prior behavior + tests stable).
function ageBandClause(context?: ExtractContext): string {
  const bands = [...new Set((context?.ageBands ?? []).filter(Boolean))];
  if (bands.length === 0) return "";
  return (
    `参加者の年代: ${bands.join(",")}。` +
    "候補は年代の傾向(例:10-20代は流行/アクティブ/映えスポット、40代以上は落ち着いた名所/温泉/食)に配慮して提案する。" +
    "ただし会話に出た候補を優先し、根拠なく捏造しない。同じ対象は1項目にまとめる。"
  );
}

export async function extractDecisions(
  lines: ChatLine[],
  context?: ExtractContext,
): Promise<{ items: ExtractedItem[]; source: "llm" | "heuristic" }> {
  if (lines.length === 0) return { items: [], source: "heuristic" };

  // Prefer Gemini (Google Cloud: Vertex/ADC or API key); then Claude; then heuristic.
  if (geminiConfigured()) {
    try {
      const items = await extractWithGemini(lines, context);
      return { items, source: "llm" };
    } catch (err) {
      console.error("[extract] Gemini failed, falling back:", err);
    }
  }
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const items = await extractWithClaude(lines, context);
      return { items, source: "llm" };
    } catch (err) {
      console.error("[extract] Claude failed, falling back to heuristic:", err);
    }
  }
  return { items: extractHeuristic(lines), source: "heuristic" };
}

// ---- Shared output normalization -----------------------------------------

type RawItem = {
  type?: string;
  title?: string;
  options?: { label?: string }[];
};

function normalize(items: RawItem[]): ExtractedItem[] {
  return items
    .filter((i) => TYPES.includes((i.type ?? "") as DecisionType))
    .map((i) => ({
      type: i.type as DecisionType,
      title: (i.title ?? "").trim(),
      options: (i.options ?? [])
        .map((o) => ({ label: (o.label ?? "").trim() }))
        .filter((o) => o.label.length > 0),
    }))
    .filter((i) => i.title.length > 0);
}

// ---- Gemini path (Vertex AI via ADC, or Gemini API key) -------------------

function geminiClientConfig():
  | { vertexai: true; project: string; location: string }
  | { apiKey: string }
  | null {
  // Vertex (ADC) takes priority — used on managed/school accounts where API
  // keys are blocked. Auth comes from `gcloud auth application-default login`.
  if (process.env.GOOGLE_CLOUD_PROJECT) {
    return {
      vertexai: true,
      project: process.env.GOOGLE_CLOUD_PROJECT,
      location: process.env.GOOGLE_CLOUD_LOCATION || "us-central1",
    };
  }
  if (process.env.GEMINI_API_KEY) {
    return { apiKey: process.env.GEMINI_API_KEY };
  }
  return null;
}

function geminiConfigured(): boolean {
  return geminiClientConfig() !== null;
}

export type Judgement = { actionable: boolean; preference: string | null };

/**
 * Cheap Gemini judge — used in production (no local Ollama). In one small call
 * it decides trip-relevance AND infers the speaker's personal preference, so
 * the AI learns each person's travel style from the chat. Returns null when no
 * LLM is configured.
 */
export async function geminiGate(message: string): Promise<Judgement | null> {
  const cfg = geminiClientConfig();
  if (!cfg) return null;
  try {
    const { GoogleGenAI, Type } = await import("@google/genai");
    const ai = new GoogleGenAI(cfg);
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
    const res = await ai.models.generateContent({
      model,
      contents: `発言:「${message.slice(0, 500)}」`,
      config: {
        systemInstruction:
          "旅行グループのチャット発言を分析する。" +
          "(1) 旅行の計画に使える具体情報(行き先/スポット/地名/日程/予算/交通/人数/好み)を含めば actionable=true、雑談だけなら false。" +
          "(2) 発言者自身の好み・苦手・要望(例:海が好き/辛いの苦手/歩くの苦手/早起き無理/予算を抑えたい)が読み取れれば preference にその短い日本語タグ(15文字以内)、なければ null。",
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            actionable: { type: Type.BOOLEAN },
            preference: { type: Type.STRING, nullable: true },
          },
          required: ["actionable"],
        },
      },
    });
    const text = res.text;
    if (!text) return null;
    const parsed = JSON.parse(text) as {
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
  } catch (e) {
    console.error("[geminiGate] failed:", e);
    return null;
  }
}

async function extractWithGemini(
  lines: ChatLine[],
  context?: ExtractContext,
): Promise<ExtractedItem[]> {
  const cfg = geminiClientConfig();
  if (!cfg) return [];
  const { GoogleGenAI, Type } = await import("@google/genai");
  const ai = new GoogleGenAI(cfg);
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const transcript = lines.map((l) => `${l.speaker}: ${l.content}`).join("\n");

  const response = await ai.models.generateContent({
    model,
    contents: `次の会話から、旅行で決めるべき項目を抽出してください。\n\n${transcript}`,
    config: {
      systemInstruction:
        "あなたは旅行の幹事を助けるアシスタントです。会話から決定項目(DecisionItem)を抽出します。" +
        "type は place(行き先/スポット)/date(日程)/budget(予算)/transport(交通手段)/other のいずれか。" +
        "title は決める対象(例:『行き先』『日程』)。options には会話に出てきた候補を入れる。" +
        "会話に根拠のない項目や候補は作らないこと。同じ対象は1項目にまとめる。" +
        ageBandClause(context),
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: {
                  type: Type.STRING,
                  enum: ["place", "date", "budget", "transport", "other"],
                },
                title: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: { label: { type: Type.STRING } },
                    required: ["label"],
                  },
                },
              },
              required: ["type", "title", "options"],
            },
          },
        },
        required: ["items"],
      },
    },
  });

  const text = response.text;
  if (!text) return [];
  const parsed = JSON.parse(text) as { items?: RawItem[] };
  return normalize(parsed.items ?? []);
}

// ---- Claude path (structured output) --------------------------------------

async function extractWithClaude(
  lines: ChatLine[],
  context?: ExtractContext,
): Promise<ExtractedItem[]> {
  const [{ default: Anthropic }, { z }, { zodOutputFormat }] = await Promise.all(
    [
      import("@anthropic-ai/sdk"),
      import("zod"),
      import("@anthropic-ai/sdk/helpers/zod"),
    ],
  );

  const Schema = z.object({
    items: z.array(
      z.object({
        type: z.enum(["place", "date", "budget", "transport", "other"]),
        title: z.string(),
        options: z.array(z.object({ label: z.string() })),
      }),
    ),
  });

  const client = new Anthropic();
  const transcript = lines.map((l) => `${l.speaker}: ${l.content}`).join("\n");

  const response = await client.messages.parse({
    model: "claude-haiku-4-5",
    max_tokens: 2000,
    system:
      "あなたは旅行の幹事を助けるアシスタントです。グループの会話から、旅行で決めるべき項目(DecisionItem)を抽出します。" +
      "type は place(行き先/スポット)/date(日程)/budget(予算)/transport(交通手段)/other のいずれか。" +
      "title は決める対象(例:『行き先』『日程』)。options には会話に出てきた候補を入れる。" +
      "会話に根拠のない項目や候補は作らないこと。同じ対象は1項目にまとめる。" +
      ageBandClause(context),
    messages: [
      {
        role: "user",
        content: `次の会話から決定項目を抽出してください。\n\n${transcript}`,
      },
    ],
    output_config: { format: zodOutputFormat(Schema) },
  });

  const parsed = response.parsed_output;
  if (!parsed) return [];
  return normalize(parsed.items as RawItem[]);
}

// ---- Heuristic fallback (no API key) --------------------------------------

const PLACE_DICTIONARY = [
  "京都", "大阪", "東京", "北海道", "沖縄", "福岡", "名古屋", "神戸", "横浜",
  "奈良", "金沢", "広島", "長野", "箱根", "熱海", "軽井沢", "鎌倉", "日光",
  "清水寺", "USJ", "ディズニー", "ディズニーランド", "ディズニーシー",
  "宮島", "道頓堀", "嵐山",
];

const TRANSPORT_DICTIONARY = ["新幹線", "電車", "飛行機", "車", "レンタカー", "バス", "フェリー"];

export function extractHeuristic(lines: ChatLine[]): ExtractedItem[] {
  const text = lines.map((l) => l.content).join("\n");
  const items: ExtractedItem[] = [];

  // Places
  const places = uniq(PLACE_DICTIONARY.filter((p) => text.includes(p)));
  if (places.length > 0) {
    items.push({
      type: "place",
      title: "行き先",
      options: places.map((label) => ({ label })),
    });
  }

  // Transport
  const transports = uniq(TRANSPORT_DICTIONARY.filter((t) => text.includes(t)));
  if (transports.length > 0) {
    items.push({
      type: "transport",
      title: "交通手段",
      options: transports.map((label) => ({ label })),
    });
  }

  // Budget: "5000円" / "1万" / "1万円"
  const budgets = uniq(
    [...text.matchAll(/(\d[\d,]*)\s*(万円|万|円)/g)].map((m) =>
      (m[1] + m[2]).replace(/\s+/g, ""),
    ),
  );
  if (budgets.length > 0) {
    items.push({
      type: "budget",
      title: "予算",
      options: budgets.map((label) => ({ label })),
    });
  }

  // Dates: "7月12日" / "12/13" / weekend words
  const dates = uniq([
    ...[...text.matchAll(/\d{1,2}\s*月\s*\d{1,2}\s*日/g)].map((m) =>
      m[0].replace(/\s+/g, ""),
    ),
    ...[...text.matchAll(/\b\d{1,2}\/\d{1,2}\b/g)].map((m) => m[0]),
    ...["来週", "再来週", "今週末", "連休", "GW", "お盆", "年末"].filter((w) =>
      text.includes(w),
    ),
  ]);
  if (dates.length > 0) {
    items.push({
      type: "date",
      title: "日程",
      options: dates.map((label) => ({ label })),
    });
  }

  return items;
}

function uniq<T>(arr: T[]): T[] {
  return [...new Set(arr)];
}
