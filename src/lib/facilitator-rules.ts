import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { tallyItem } from "@/lib/tally";
import { createAdminClient } from "@/lib/supabase/admin";

// Rule-based facilitation — ZERO LLM tokens. Runs on events (group created,
// decision confirmed, or a manual "進行して" tap), NOT on every chat message.
// It walks the essential decisions in order and nudges only the next one.

const ESSENTIALS = [
  { type: "date", title: "日程" },
  { type: "place", title: "行き先" },
  { type: "budget", title: "予算" },
  { type: "transport", title: "交通手段" },
] as const;

const NONE_UUID = "00000000-0000-0000-0000-000000000000";

async function postAi(
  supabase: SupabaseClient,
  groupId: string,
  message: string,
  pollItemId?: string,
) {
  if (pollItemId) {
    // One poll per decision item — don't repost.
    const { data: existing } = await supabase
      .from("messages")
      .select("id")
      .eq("group_id", groupId)
      .eq("poll_item_id", pollItemId)
      .limit(1);
    if (existing?.length) return;
  } else {
    // Avoid back-to-back duplicate text nudges.
    const { data: last } = await supabase
      .from("messages")
      .select("content, is_ai")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false })
      .limit(1);
    if (last?.[0]?.is_ai && last[0].content === message) return;
  }

  const admin = createAdminClient();
  await admin.from("messages").insert({
    group_id: groupId,
    user_id: null,
    is_ai: true,
    content: message.slice(0, 2000),
    poll_item_id: pollItemId ?? null,
  });
}

export async function runFacilitator(
  supabase: SupabaseClient,
  groupId: string,
): Promise<void> {
  const { data: members } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", groupId);
  const memberCount = members?.length ?? 0;

  const { data: items } = await supabase
    .from("decision_items")
    .select("id, type, title, status")
    .eq("group_id", groupId);
  const itemIds = (items ?? []).map((i) => i.id);

  const { data: options } = await supabase
    .from("item_options")
    .select("id, item_id, label")
    .in("item_id", itemIds.length ? itemIds : [NONE_UUID]);
  const { data: responses } = await supabase
    .from("item_responses")
    .select("item_id, user_id, option_id, stance")
    .in("item_id", itemIds.length ? itemIds : [NONE_UUID]);

  for (const es of ESSENTIALS) {
    const item =
      (items ?? []).find((i) => i.type === es.type && i.title === es.title) ??
      (items ?? []).find((i) => i.type === es.type);

    // Not started yet → create it and nudge.
    if (!item) {
      const { data: created } = await supabase
        .from("decision_items")
        .insert({ group_id: groupId, type: es.type, title: es.title, source: "ai" })
        .select("id")
        .single();
      if (es.type === "date" && created) {
        await postAi(
          supabase,
          groupId,
          "はじめまして、進行役のしおりAIです🤖 まずは日程から！行ける日をカレンダーでタップして教えてね。",
          created.id,
        );
      } else {
        await postAi(
          supabase,
          groupId,
          `次は「${es.title}」を決めよう。候補をチャットで挙げて、「会話から整理」を押すと候補になるよ。`,
        );
      }
      return;
    }

    if (item.status === "decided") continue;

    // Dates are handled by the in-chat calendar (posted at start) until decided.
    if (es.type === "date") return;

    const opts = (options ?? [])
      .filter((o) => o.item_id === item.id)
      .map((o) => ({ id: o.id, label: o.label }));
    const resp = (responses ?? [])
      .filter((r) => r.item_id === item.id)
      .map((r) => ({
        user_id: r.user_id,
        option_id: r.option_id,
        stance: r.stance,
      }));

    if (opts.length === 0) {
      await postAi(
        supabase,
        groupId,
        `「${es.title}」の候補がまだ無いよ。案を挙げて「会話から整理」で候補にしてね。`,
      );
      return;
    }

    const t = tallyItem(memberCount, opts, resp);
    if (!t.quorumMet) {
      const remaining = Math.max(
        0,
        Math.ceil(memberCount / 2) - t.respondentCount,
      );
      await postAi(
        supabase,
        groupId,
        `「${es.title}」の候補が揃ってきたよ。下から投票してね👇（回答 ${t.respondentCount}/${memberCount}${remaining > 0 ? `、あと${remaining}人` : ""}）`,
        item.id,
      );
      return;
    }

    // Quorum reached but not confirmed.
    await postAi(
      supabase,
      groupId,
      `「${es.title}」は${t.leader ? `「${t.leader.label}」が優勢で` : ""}もう決められそう！「しおり」から確定してね。`,
    );
    return;
  }
  // All essentials decided → gentle wrap-up.
  await postAi(
    supabase,
    groupId,
    "主要な項目は全部決まったね🎉 しおりで最終案を確認してみて！",
  );
}
