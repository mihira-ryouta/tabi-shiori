"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { distillConsiderations, type ChatTurn } from "@/lib/considerations";

export async function saveOnboarding(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const display_name = String(formData.get("display_name") ?? "").trim();
  const age_band = String(formData.get("age_band") ?? "").trim();
  const nearest_station = String(formData.get("nearest_station") ?? "").trim();
  const considerations = String(formData.get("considerations") ?? "").trim();
  const departure_pref = String(formData.get("departure_pref") ?? "").trim();
  if (!display_name || !age_band) redirect("/onboarding");

  const patch: Record<string, unknown> = {
    display_name,
    age_band,
    considerations: considerations || null,
    departure_pref: departure_pref || null,
  };

  const { data: current } = await supabase
    .from("profiles")
    .select("nearest_station")
    .eq("id", user.id)
    .single();
  if (nearest_station && nearest_station !== (current?.nearest_station ?? "")) {
    // Require a station picked from the autocomplete (coordinates present);
    // reject a hand-typed name that wasn't selected.
    const pickedLat = Number(formData.get("nearest_station_lat"));
    const pickedLng = Number(formData.get("nearest_station_lng"));
    const hasPicked =
      Number.isFinite(pickedLat) &&
      Number.isFinite(pickedLng) &&
      formData.get("nearest_station_lat") !== "";
    if (!hasPicked) {
      redirect(
        "/onboarding?error=" +
          encodeURIComponent("最寄駅は候補から選択してください"),
      );
    }
    patch.nearest_station = nearest_station;
    patch.nearest_station_lat = pickedLat;
    patch.nearest_station_lng = pickedLng;
  }

  // Upsert (not update): the auth trigger normally creates the profiles row,
  // but if it's missing for any reason, a plain update() silently affects 0
  // rows and the nickname never gets saved.
  const { error } = await supabase
    .from("profiles")
    .upsert({ id: user.id, ...patch });
  if (error) {
    redirect("/onboarding?error=" + encodeURIComponent(error.message));
  }

  revalidatePath("/", "layout");
  redirect("/groups");
}

/**
 * One turn of the onboarding "considerations" chat: the AI replies and returns a
 * prose summary + tags. The summary is shown in an editable textarea the user
 * can correct before saving (persisted by saveOnboarding), so we don't write to
 * the DB here.
 */
export async function talkConsiderations(
  history: ChatTurn[],
  message: string,
): Promise<{ reply: string; considerations: string[]; summary: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user)
    return { reply: "ログインが必要です。", considerations: [], summary: "" };

  return distillConsiderations(history ?? [], message ?? "");
}
