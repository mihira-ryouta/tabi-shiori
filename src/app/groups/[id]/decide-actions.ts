"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { runFacilitator } from "@/lib/facilitator-rules";

async function member() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? supabase : null;
}

/** Confirm a decision item, fixing its chosen option (quorum or delegation). */
export async function decideItem(formData: FormData) {
  const groupId = String(formData.get("group_id") ?? "");
  const itemId = String(formData.get("item_id") ?? "");
  const optionId = String(formData.get("option_id") ?? "") || null;
  if (!itemId) return;

  const supabase = await member();
  if (!supabase) return;

  await supabase
    .from("decision_items")
    .update({ status: "decided", chosen_option_id: optionId })
    .eq("id", itemId);

  // Advance facilitation to the next essential (rule-based, no LLM).
  if (groupId) {
    try {
      await runFacilitator(supabase, groupId);
    } catch (e) {
      console.error("[decideItem] facilitator failed:", e);
    }
    revalidatePath(`/groups/${groupId}`);
  }
}

/** Re-open a decided item for more discussion. */
export async function reopenItem(formData: FormData) {
  const groupId = String(formData.get("group_id") ?? "");
  const itemId = String(formData.get("item_id") ?? "");
  if (!itemId) return;

  const supabase = await member();
  if (!supabase) return;

  await supabase
    .from("decision_items")
    .update({ status: "proposed", chosen_option_id: null })
    .eq("id", itemId);

  if (groupId) revalidatePath(`/groups/${groupId}`);
}

/** Set (or clear) a decision deadline. */
export async function setDeadline(formData: FormData) {
  const groupId = String(formData.get("group_id") ?? "");
  const itemId = String(formData.get("item_id") ?? "");
  const deadline = String(formData.get("deadline") ?? "").trim();
  if (!itemId) return;

  const supabase = await member();
  if (!supabase) return;

  await supabase
    .from("decision_items")
    .update({ deadline: deadline ? new Date(deadline).toISOString() : null })
    .eq("id", itemId);

  if (groupId) revalidatePath(`/groups/${groupId}`);
}
