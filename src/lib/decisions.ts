import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  extractDecisions,
  type ChatLine,
  type ExtractedItem,
} from "@/lib/extract";
import { geocode, placeInfo } from "@/lib/geo";

/**
 * Persist extracted/proposed decision items + options (idempotent) and geocode
 * place candidates. Shared by chat extraction and the AI's proactive proposals.
 */
export async function persistDecisionItems(
  supabase: SupabaseClient,
  groupId: string,
  items: ExtractedItem[],
  source: string,
): Promise<void> {
  for (const item of items) {
    const { data: existing } = await supabase
      .from("decision_items")
      .select("id")
      .eq("group_id", groupId)
      .eq("type", item.type)
      .eq("title", item.title)
      .maybeSingle();

    let itemId = existing?.id;
    if (!itemId) {
      const { data: created } = await supabase
        .from("decision_items")
        .insert({ group_id: groupId, type: item.type, title: item.title, source })
        .select("id")
        .single();
      itemId = created?.id;
    }
    if (!itemId) continue;

    if (item.options.length > 0) {
      await supabase.from("item_options").upsert(
        item.options.map((o) => ({
          item_id: itemId,
          label: o.label,
          meta: o.meta ?? {},
        })),
        { onConflict: "item_id,label", ignoreDuplicates: true },
      );
    }

    // Geocode place candidates so the map can pin them.
    if (item.type === "place") {
      const { data: opts } = await supabase
        .from("item_options")
        .select("id, label, meta")
        .eq("item_id", itemId);
      for (const o of opts ?? []) {
        const meta = (o.meta ?? {}) as Record<string, unknown>;
        if (typeof meta.lat === "number") continue;
        // Places API (New) for rating/price; fall back to plain geocoding.
        const info = (await placeInfo(o.label)) ?? (await geocode(o.label));
        if (info) {
          const extra: Record<string, unknown> = {
            lat: info.lat,
            lng: info.lng,
            address: info.address,
            placeId: info.placeId,
          };
          if ("rating" in info && info.rating != null) extra.rating = info.rating;
          if ("priceLevel" in info && info.priceLevel)
            extra.priceLevel = info.priceLevel;
          await supabase
            .from("item_options")
            .update({ meta: { ...meta, ...extra } })
            .eq("id", o.id);
        }
      }
    }
  }
}

/** Read the group's chat, extract decisions, and persist them. */
export async function syncDecisions(
  supabase: SupabaseClient,
  groupId: string,
): Promise<void> {
  const { data: messages } = await supabase
    .from("messages")
    .select("user_id, content, is_ai")
    .eq("group_id", groupId)
    .order("created_at", { ascending: true })
    .limit(300);

  const human = (messages ?? []).filter((m) => !m.is_ai && m.user_id);
  if (human.length === 0) return;

  const ids = [...new Set(human.map((m) => m.user_id))];
  const { data: profiles } = await supabase
    .from("profiles")
    .select("id, display_name")
    .in("id", ids);
  const nameById = new Map(
    (profiles ?? []).map((p) => [p.id, p.display_name || "名無し"]),
  );

  const lines: ChatLine[] = human.map((m) => ({
    speaker: nameById.get(m.user_id) ?? "名無し",
    content: m.content,
  }));

  // Age distribution of the group's members → steer place candidates by age band.
  const { data: memberRows } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", groupId);
  const memberIds = [...new Set((memberRows ?? []).map((r) => r.user_id))];
  let ageBands: string[] = [];
  if (memberIds.length > 0) {
    const { data: ageRows } = await supabase
      .from("profiles")
      .select("age_band")
      .in("id", memberIds);
    ageBands = [
      ...new Set(
        (ageRows ?? [])
          .map((r) => r.age_band)
          .filter((b): b is string => !!b),
      ),
    ];
  }

  const { items, source } = await extractDecisions(lines, { ageBands });
  await persistDecisionItems(supabase, groupId, items, source);
}
