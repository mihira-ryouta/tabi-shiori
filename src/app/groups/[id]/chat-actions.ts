"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { localJudge } from "@/lib/local-llm";
import { syncDecisions, persistDecisionItems } from "@/lib/decisions";
import { runFacilitator } from "@/lib/facilitator-rules";
import { extractHeuristic, geminiGate } from "@/lib/extract";
import { placeCard, type PlaceCard } from "@/lib/shiori-ai";
import { haversineKm, placeInfo, placesMatch } from "@/lib/geo";
import { firstUrl, fetchLinkPreview } from "@/lib/link-preview";
import { identifyPlaceFromText, identifyPlaceFromImage } from "@/lib/identify";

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

  // Pasted link (TikTok/YouTube/etc.) → independent of the normal chit-chat
  // gate below, try to confidently identify ONE specific real place from its
  // title/caption and card it. Silent no-op if the link can't be read or the
  // place can't be identified with confidence (see [[identify]]).
  const url = firstUrl(text);
  if (url) {
    try {
      const preview = await fetchLinkPreview(url);
      const evidence = [preview?.title, preview?.description].filter(Boolean).join(" / ");
      const id = evidence ? await identifyPlaceFromText(evidence) : null;
      if (id) await verifyAndCardPlace(supabase, groupId, id.name);
    } catch (e) {
      console.error("[link-place] failed:", e);
    }
  }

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

/**
 * Runs after a human posts a photo in chat. If a specific real place can be
 * confidently identified from the photo (signage/logo/landmark — see
 * [[identify]]), post its info card. Otherwise stays completely silent: a
 * wrong-place card is the one outcome to avoid, so "no reaction" is the safe
 * default whenever the photo is ambiguous.
 */
export async function onChatImage(groupId: string, imageUrl: string) {
  if (!groupId || !imageUrl) return;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  try {
    const id = await identifyPlaceFromImage(imageUrl);
    if (!id) return;
    await verifyAndCardPlace(supabase, groupId, id.name);
  } catch (e) {
    console.error("[onChatImage] failed:", e);
  }
}

/**
 * Take an AI-identified place name (from a link or photo — never typed by a
 * human), re-verify it against the real map, and only then let it into the
 * normal decision/card pipeline. Guards against the identification step and
 * the geocoder each independently drifting onto the wrong place.
 */
async function verifyAndCardPlace(
  supabase: Awaited<ReturnType<typeof createClient>>,
  groupId: string,
  candidateName: string,
) {
  const info = await placeInfo(candidateName);
  if (!info) return; // couldn't verify it exists on the map → stay silent
  if (!info.placeId && info.name && !placesMatch(candidateName, info.name))
    return; // fallback only: name drifted to a different place → stay silent

  await persistDecisionItems(
    supabase,
    groupId,
    [
      {
        type: "place",
        title: "行き先",
        options: [
          {
            label: candidateName,
            meta: {
              lat: info.lat,
              lng: info.lng,
              address: info.address,
              placeId: info.placeId,
              rating: info.rating,
              priceLevel: info.priceLevel,
            },
          },
        ],
      },
    ],
    "auto",
  );
  await postPlaceCards(supabase, groupId);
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
  placeId?: string;
  rating?: number;
  priceLevel?: string;
};

const SAME_PLACE_KM = 0.15; // legacy fallback only: within ~150m when placeId is unavailable

/**
 * For each place candidate that actually exists on the map (has geocoded
 * coordinates) and hasn't been carded yet, post ONE concise info card. Deduped
 * by placeId first; geocoded proximity is only a fallback for legacy rows that
 * still lack placeId, so re-wording the same spot doesn't post 3 cards.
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

  // Prior cards (from AI messages that carry a place card): used for name dedup,
  // geo-proximity dedup, and the running per-person total.
  const { data: carded } = await supabase
    .from("messages")
    .select("card")
    .eq("group_id", groupId)
    .eq("is_ai", true)
    .not("card", "is", null);
  const priorCards = (carded ?? [])
    .map((m) => m.card as PlaceCard | null)
    .filter((c): c is PlaceCard => !!c);
  const done = new Set(priorCards.map((c) => c.name).filter(Boolean));
  const cardedPlaceIds = new Set<string>();
  const legacyCardedCoords: { lat: number; lng: number }[] = [];
  for (const c of priorCards) {
    const opt = (options ?? []).find((o) => o.label === c.name);
    const meta = (opt?.meta ?? {}) as PlaceMeta;
    if (meta.placeId) cardedPlaceIds.add(meta.placeId);
    if (!meta.placeId && typeof meta.lat === "number" && typeof meta.lng === "number") {
      legacyCardedCoords.push({ lat: meta.lat, lng: meta.lng });
    }
  }
  let totalSoFarYen = priorCards.reduce((s, c) => s + (c.perPersonYen ?? 0), 0);

  const admin = createAdminClient();
  let posted = 0;
  for (const o of options ?? []) {
    if (posted >= 3) break; // don't flood the chat in one turn
    const meta = (o.meta ?? {}) as PlaceMeta;
    if (typeof meta.lat !== "number" || typeof meta.lng !== "number" || done.has(o.label))
      continue; // unverified / already carded
    const coord = { lat: meta.lat, lng: meta.lng };
    const isSameSpotAsBefore =
      !!meta.placeId && cardedPlaceIds.has(meta.placeId)
        ? true
        : legacyCardedCoords.some((c) => haversineKm(c, coord) < SAME_PLACE_KM);
    if (isSameSpotAsBefore) {
      done.add(o.label); // don't re-check this label again either
      continue;
    }
    const card = await placeCard({
      name: o.label,
      address: meta.address,
      rating: meta.rating,
      priceLevel: meta.priceLevel,
    });
    if (!card) continue;
    totalSoFarYen += card.perPersonYen ?? 0;
    card.totalSoFarYen = totalSoFarYen;
    await admin.from("messages").insert({
      group_id: groupId,
      user_id: null,
      is_ai: true,
      content: `📍 ${card.name}｜1人あたり ${card.perPerson ?? "—"}`,
      card,
    });
    done.add(o.label);
    if (meta.placeId) cardedPlaceIds.add(meta.placeId);
    else legacyCardedCoords.push(coord);
    posted++;
  }
}
