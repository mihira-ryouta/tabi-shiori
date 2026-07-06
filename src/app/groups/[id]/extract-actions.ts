"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { syncDecisions } from "@/lib/decisions";

export async function runExtraction(formData: FormData) {
  const groupId = String(formData.get("group_id") ?? "");
  if (!groupId) return;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await syncDecisions(supabase, groupId);
  revalidatePath(`/groups/${groupId}`);
}
