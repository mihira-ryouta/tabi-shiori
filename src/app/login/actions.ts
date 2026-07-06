"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export async function signInWithGoogle() {
  const supabase = await createClient();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  const origin = `${proto}://${host}`;

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${origin}/auth/callback` },
  });
  if (error || !data?.url) {
    redirect(
      "/login?error=" +
        encodeURIComponent(error?.message ?? "Googleログインを開始できませんでした"),
    );
  }
  redirect(data.url);
}

export async function login(formData: FormData) {
  const supabase = await createClient();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    // Keep the entered email so the user doesn't have to retype it.
    redirect(
      "/login?error=" +
        encodeURIComponent(error.message) +
        "&email=" +
        encodeURIComponent(email),
    );
  }
  revalidatePath("/", "layout");
  redirect("/");
}

export async function signup(formData: FormData) {
  const supabase = await createClient();
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  // No display name here — it's collected on /onboarding right after sign-up.
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) {
    redirect(
      "/login?error=" +
        encodeURIComponent(error.message) +
        "&email=" +
        encodeURIComponent(email),
    );
  }
  // When "Confirm email" is ON, signUp returns no session — the user must click
  // the link in the confirmation email before logging in. Guide them instead of
  // sending them into /onboarding (where middleware would bounce them back).
  if (!data.session) {
    redirect(
      "/login?error=" +
        encodeURIComponent(
          "確認メールを送信しました。メール内リンクで登録を完了してください。",
        ) +
        "&email=" +
        encodeURIComponent(email),
    );
  }
  revalidatePath("/", "layout");
  redirect("/onboarding");
}

export async function signout() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}
