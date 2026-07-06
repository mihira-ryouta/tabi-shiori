"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/** Assign a task (to yourself or another member) — manual or organizer-driven. */
export async function createTask(
  groupId: string,
  assigneeId: string,
  title: string,
  dueDate?: string,
) {
  const t = title.trim().slice(0, 200);
  if (!groupId || !assigneeId || !t) return;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await supabase.from("member_tasks").insert({
    group_id: groupId,
    user_id: assigneeId,
    created_by: user.id,
    title: t,
    due_date: dueDate || null,
  });
  revalidatePath(`/groups/${groupId}`);
  revalidatePath("/");
}

export async function toggleTask(groupId: string, taskId: string, done: boolean) {
  if (!taskId) return;
  const supabase = await createClient();
  await supabase.from("member_tasks").update({ done }).eq("id", taskId);
  revalidatePath(`/groups/${groupId}`);
  revalidatePath("/");
}

export async function deleteTask(groupId: string, taskId: string) {
  if (!taskId) return;
  const supabase = await createClient();
  await supabase.from("member_tasks").delete().eq("id", taskId);
  revalidatePath(`/groups/${groupId}`);
  revalidatePath("/");
}
