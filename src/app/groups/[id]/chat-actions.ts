"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { localJudge } from "@/lib/local-llm";
import { syncDecisions } from "@/lib/decisions";
import { runFacilitator } from "@/lib/facilitator-rules";
import { extractHeuristic, geminiGate } from "@/lib/extract";
import { placeCard } from "@/lib/shiori-ai";

/**
 * Runs after a human posts a chat message. しおりAI is an INFORMATION ORGANIZER,
 * not a chat partner — it never small-talks. It only:
 *   1. Judges relevance (0-token local LLM → cheap Gemini → heuristic) and
 *      learns the speaker's travel preferences.
 *   2. If relevant → extracts + geocodes decision candidates, posts a concise
 *      info card for each verified place candidate, and advances facilitation.
 */
export async function onChatMessage(groupId: string, text: string) {
  if (!groupId || !text.trim()) return;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  // One judge pass (local LLM free in dev → cheap Gemini in prod → heuristic):
  //   actionable = is this trip-relevant?   preference = speaker's travel style
  let actionable = false;
  let preference: string | null = null;
  const local = await localJudge(text);
  if (local) {
    actionable = local.actionable;
    preference = local.preference;
  } else {
    const g = await geminiGate(text);
    if (g) {
      actionable = g.actionable;
      preference = g.preference;
    } else {
      actionable = extractHeuristic([{ speaker: "", content: text }]).length > 0;
    }
  }

  // Learn the person's preferences from the chat (deduped) — no manual form.
  if (preference) {
    await supabase.from("member_prefs").upsert(
      { group_id: groupId, user_id: user.id, label: preference.slice(0, 40) },
      { onConflict: "group_id,user_id,label", ignoreDuplicates: true },
    );
  }

  // Pure chit-chat → organize nothing, say nothing.
  if (!actionable) return;

  try {
    await syncDecisions(supabase, groupId);
    await postPlaceCards(supabase, groupId);
    await nudgeTransport(supabase, groupId, text);
    // If the current step just got candidates, surface its poll (dedup'd).
    await runFacilitator(supabase, groupId);
  } catch (e) {
    console.error("[onChatMessage] organize failed:", e);
  }
}

const TRANSPORT_RE = /(電車|車|レンタカー|新幹線|バス|運転|移動手段|ドライブ)/;
const TRANSPORT_NUDGE = "🚌 移動手段の話が出たね。";

/**
 * When the group starts discussing how to get there, the organizer asks them to
 * pick the mode first (train vs car) — posted once, until a mode is chosen.
 */
async function nudgeTransport(
  supabase: Awaited<ReturnType<typeof createClient>>,
  groupId: string,
  text: string,
) {
  if (!TRANSPORT_RE.test(text)) return;

  const { data: gt } = await supabase
    .from("group_transport")
    .select("mode")
    .eq("group_id", groupId)
    .maybeSingle();
  if (gt?.mode) return; // already decided

  const { data: prior } = await supabase
    .from("messages")
    .select("id")
    .eq("group_id", groupId)
    .eq("is_ai", true)
    .ilike("content", `${TRANSPORT_NUDGE}%`)
    .limit(1);
  if (prior?.length) return; // already nudged

  const admin = createAdminClient();
  await admin.from("messages").insert({
    group_id: groupId,
    user_id: null,
    is_ai: true,
    content:
      `${TRANSPORT_NUDGE}まず「電車 or 車」を選ぼう。` +
      "『グループ情報 → 🚌移動手段』から選ぶと、集合駅や車のピックアップ経路を自動で組み立てるよ。",
  });
}

type PlaceMeta = {
  lat?: number;
  lng?: number;
  address?: string;
  rating?: number;
  priceLevel?: string;
};

/**
 * For each place candidate that actually exists on the map (has geocoded
 * coordinates) and hasn't been carded yet, post ONE concise info card. Deduped
 * by place name so a candidate is carded once.
 */
async function postPlaceCards(
  supabase: Awaited<ReturnType<typeof createClient>>,
  groupId: string,
) {
  const { data: items } = await supabase
    .from("decision_items")
    .select("id, type")
    .eq("group_id", groupId)
    .eq("type", "place");
  const placeItemIds = (items ?? []).map((i) => i.id);
  if (placeItemIds.length === 0) return;

  const { data: options } = await supabase
    .from("item_options")
    .select("label, meta")
    .in("item_id", placeItemIds);

  // Names already carded (from AI messages that carry a place card).
  const { data: carded } = await supabase
    .from("messages")
    .select("card")
    .eq("group_id", groupId)
    .eq("is_ai", true)
    .not("card", "is", null);
  const done = new Set(
    (carded ?? [])
      .map((m) => (m.card as { name?: string } | null)?.name)
      .filter(Boolean),
  );

  const admin = createAdminClient();
  let posted = 0;
  for (const o of options ?? []) {
    if (posted >= 3) break; // don't flood the chat in one turn
    const meta = (o.meta ?? {}) as PlaceMeta;
    if (typeof meta.lat !== "number" || done.has(o.label)) continue; // unverified / already carded
    const card = await placeCard({
      name: o.label,
      address: meta.address,
      rating: meta.rating,
      priceLevel: meta.priceLevel,
    });
    if (!card) continue;
    await admin.from("messages").insert({
      group_id: groupId,
      user_id: null,
      is_ai: true,
      content: `📍 ${card.name}｜1人あたり ${card.perPerson ?? "—"}`,
      card,
    });
    done.add(o.label);
    posted++;
  }
}
