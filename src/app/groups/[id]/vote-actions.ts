"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { runFacilitator } from "@/lib/facilitator-rules";

/** One-tap vote from an in-chat poll (records a "yes" for the chosen option). */
export async function castVote(
  groupId: string,
  itemId: string,
  optionId: string,
) {
  if (!itemId || !optionId) return;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await supabase.from("item_responses").upsert(
    { item_id: itemId, user_id: user.id, option_id: optionId, stance: "yes" },
    { onConflict: "item_id,user_id" },
  );
  revalidatePath(`/groups/${groupId}`);
}

/** Confirm a decision straight from the chat poll, then advance facilitation. */
export async function confirmDecision(
  groupId: string,
  itemId: string,
  optionId: string,
) {
  if (!itemId) return;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await supabase
    .from("decision_items")
    .update({ status: "decided", chosen_option_id: optionId || null })
    .eq("id", itemId);

  try {
    await runFacilitator(supabase, groupId);
  } catch (e) {
    console.error("[confirmDecision] facilitator failed:", e);
  }
  revalidatePath(`/groups/${groupId}`);
}

export async function submitVote(formData: FormData) {
  const groupId = String(formData.get("group_id") ?? "");
  const itemId = String(formData.get("item_id") ?? "");
  const optionId = String(formData.get("option_id") ?? "");
  const stance = String(formData.get("stance") ?? "");
  if (!itemId || !["yes", "ok", "no"].includes(stance)) return;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await supabase.from("item_responses").upsert(
    {
      item_id: itemId,
      user_id: user.id,
      option_id: optionId || null,
      stance,
    },
    { onConflict: "item_id,user_id" },
  );

  if (groupId) revalidatePath(`/groups/${groupId}`);
}
