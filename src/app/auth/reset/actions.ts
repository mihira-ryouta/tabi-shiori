"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function updatePassword(formData: FormData) {
  const password = String(formData.get("password") ?? "");
  if (password.length < 6) {
    redirect("/auth/reset?error=" + encodeURIComponent("パスワードは6文字以上にしてください"));
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(
      "/login?error=" +
        encodeURIComponent("リンクの有効期限が切れています。もう一度お試しください。"),
    );
  }

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    redirect("/auth/reset?error=" + encodeURIComponent(error.message));
  }
  revalidatePath("/", "layout");
  redirect("/");
}
