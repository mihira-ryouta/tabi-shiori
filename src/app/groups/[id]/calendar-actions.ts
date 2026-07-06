"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { runFacilitator } from "@/lib/facilitator-rules";

const SLOTS = ["am", "pm", "night", "allday"] as const;

/** Toggle the current user's availability on a specific date + time slot. */
export async function toggleSlot(
  groupId: string,
  dateISO: string,
  slot: string,
) {
  if (!groupId || !dateISO) return;
  if (!SLOTS.includes(slot as (typeof SLOTS)[number])) return;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const { data: existing } = await supabase
    .from("date_availability")
    .select("date")
    .eq("group_id", groupId)
    .eq("user_id", user.id)
    .eq("date", dateISO)
    .eq("slot", slot)
    .maybeSingle();

  if (existing) {
    await supabase
      .from("date_availability")
      .delete()
      .eq("group_id", groupId)
      .eq("user_id", user.id)
      .eq("date", dateISO)
      .eq("slot", slot);
  } else {
    await supabase
      .from("date_availability")
      .insert({ group_id: groupId, user_id: user.id, date: dateISO, slot });
  }
  revalidatePath(`/groups/${groupId}`);
}

/** Confirm the winning date: record it as the chosen option and advance. */
export async function confirmDate(
  groupId: string,
  itemId: string,
  dateISO: string,
  label: string,
  slot?: string,
) {
  if (!itemId || !label) return;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  const { data: existing } = await supabase
    .from("item_options")
    .select("id")
    .eq("item_id", itemId)
    .eq("label", label)
    .maybeSingle();
  let optId = existing?.id;
  if (!optId) {
    const { data: created } = await supabase
      .from("item_options")
      .insert({ item_id: itemId, label, meta: { date: dateISO, slot: slot ?? "allday" } })
      .select("id")
      .single();
    optId = created?.id;
  }

  await supabase
    .from("decision_items")
    .update({ status: "decided", chosen_option_id: optId ?? null })
    .eq("id", itemId);

  try {
    await runFacilitator(supabase, groupId);
  } catch (e) {
    console.error("[confirmDate] facilitator failed:", e);
  }
  revalidatePath(`/groups/${groupId}`);
}
