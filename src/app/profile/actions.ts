"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function updateProfile(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const display_name = String(formData.get("display_name") ?? "").trim();
  const age_band = String(formData.get("age_band") ?? "").trim();
  const considerations = String(formData.get("considerations") ?? "").trim();
  const nearest_station = String(formData.get("nearest_station") ?? "").trim();
  const departure_pref = String(formData.get("departure_pref") ?? "").trim();

  const patch: Record<string, unknown> = {
    display_name,
    age_band: age_band || null,
    considerations: considerations || null,
    has_car: formData.get("has_car") === "on",
    departure_pref: departure_pref || null,
  };

  // Nearest station: prefer coordinates picked from the autocomplete; otherwise
  // geocode the typed text. Only re-resolve when the text changed.
  const pickedLat = Number(formData.get("nearest_station_lat"));
  const pickedLng = Number(formData.get("nearest_station_lng"));
  const hasPicked = Number.isFinite(pickedLat) && Number.isFinite(pickedLng)
    && formData.get("nearest_station_lat") !== "";
  const { data: current } = await supabase
    .from("profiles")
    .select("nearest_station")
    .eq("id", user.id)
    .single();
  const stationChanged = nearest_station !== (current?.nearest_station ?? "");
  if (stationChanged) {
    if (!nearest_station) {
      patch.nearest_station = null;
      patch.nearest_station_lat = null;
      patch.nearest_station_lng = null;
    } else if (hasPicked) {
      patch.nearest_station = nearest_station;
      patch.nearest_station_lat = pickedLat;
      patch.nearest_station_lng = pickedLng;
    } else {
      // Changed but not selected from the autocomplete → require a real pick.
      redirect(
        "/profile?error=" +
          encodeURIComponent("最寄駅は候補から選択してください"),
      );
    }
  }

  // Optional avatar upload.
  const file = formData.get("avatar");
  if (file instanceof File && file.size > 0) {
    if (file.size > 5 * 1024 * 1024) {
      redirect("/profile?error=" + encodeURIComponent("画像は5MB以下にしてください"));
    }
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
    const path = `${user.id}/avatar.${ext}`;
    const { error: upErr } = await supabase.storage
      .from("avatars")
      .upload(path, file, { upsert: true, contentType: file.type || undefined });
    if (upErr) {
      redirect("/profile?error=" + encodeURIComponent("画像のアップロードに失敗しました"));
    }
    const { data: pub } = supabase.storage.from("avatars").getPublicUrl(path);
    // Cache-bust so the new image shows immediately.
    patch.avatar_url = `${pub.publicUrl}?v=${Date.now()}`;
  }

  const { error } = await supabase.from("profiles").update(patch).eq("id", user.id);
  if (error) {
    redirect("/profile?error=" + encodeURIComponent(error.message));
  }
  revalidatePath("/profile");
  revalidatePath("/", "layout");
  redirect("/profile?ok=1");
}

/** Permanently delete the signed-in user's account and all their data. */
export async function deleteAccount() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Deleting the auth user cascades to profiles, group_members, messages, etc.
  // (all FKs use ON DELETE CASCADE). Requires the service-role admin client.
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) {
    redirect("/profile?error=" + encodeURIComponent("アカウント削除に失敗しました"));
  }
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login?error=" + encodeURIComponent("アカウントを削除しました"));
}
