"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { runFacilitator } from "@/lib/facilitator-rules";

export async function createGroup(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    redirect("/groups?error=" + encodeURIComponent("グループ名を入力してください"));
  }

  const { data, error } = await supabase
    .from("trip_groups")
    .insert({ name, owner_id: user.id })
    .select("id")
    .single();

  if (error) {
    redirect("/groups?error=" + encodeURIComponent(error.message));
  }

  // Invite selected friends (only real friends of the caller are added).
  const friendIds = formData.getAll("friend_ids").map(String).filter(Boolean);
  for (const friendId of friendIds) {
    await supabase.rpc("add_member_by_friend", {
      gid: data.id,
      friend: friendId,
    });
  }

  // Kick off facilitation inside the chat (rule-based, no LLM).
  try {
    await runFacilitator(supabase, data.id);
  } catch (e) {
    console.error("[createGroup] facilitator failed:", e);
  }

  revalidatePath("/groups");
  redirect(`/groups/${data.id}/chat`); // straight into the chat, LINE-style
}

export async function joinGroup(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const code = String(formData.get("code") ?? "").trim();
  const { data, error } = await supabase.rpc("join_group_by_code", { code });

  if (error) {
    redirect("/groups?error=" + encodeURIComponent("招待コードが無効です"));
  }
  revalidatePath("/groups");
  redirect(`/groups/${data}/chat`);
}

export async function leaveGroup(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const groupId = String(formData.get("group_id") ?? "");
  await supabase
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", user.id);

  revalidatePath("/groups");
  redirect("/groups");
}
