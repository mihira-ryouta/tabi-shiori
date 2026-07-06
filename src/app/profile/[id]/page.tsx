import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import AppHeader from "@/components/AppHeader";

/** Read-only view of another member's profile (tap their name/avatar to get here). */
export default async function MemberProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  if (id === user.id) redirect("/profile"); // own profile → the editable page

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, avatar_url, age_band, considerations, nearest_station, has_car")
    .eq("id", id)
    .maybeSingle();

  if (!profile) {
    return (
      <div className="mx-auto min-h-screen max-w-md bg-[#f7f8fa] pb-20">
        <AppHeader title="プロフィール" back="/groups" />
        <p className="p-6 text-center text-sm text-slate-400">
          このユーザーは見つかりませんでした。
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-md bg-[#f7f8fa] pb-20">
      <AppHeader title={profile.display_name || "プロフィール"} back="/groups" />

      <div className="p-4">
        <div className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
          <div className="mb-1 flex flex-col items-center">
            {profile.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatar_url}
                alt="プロフィール写真"
                className="h-24 w-24 rounded-full object-cover ring-2 ring-[#06C755]/30"
              />
            ) : (
              <div className="flex h-24 w-24 items-center justify-center rounded-full bg-[#06C755] text-4xl font-bold text-white">
                {(profile.display_name || "?").charAt(0)}
              </div>
            )}
            <p className="mt-2 text-base font-bold text-slate-800">
              {profile.display_name || "名無し"}
            </p>
          </div>

          {profile.age_band ? (
            <div className="rounded-xl bg-slate-50 px-3 py-2.5">
              <span className="text-xs font-medium text-slate-500">年齢帯</span>
              <p className="text-sm text-slate-700">{profile.age_band}</p>
            </div>
          ) : null}

          {profile.nearest_station ? (
            <div className="rounded-xl bg-slate-50 px-3 py-2.5">
              <span className="text-xs font-medium text-slate-500">最寄駅</span>
              <p className="text-sm text-slate-700">{profile.nearest_station}</p>
            </div>
          ) : null}

          {profile.has_car ? (
            <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-600">
              🚗 車を出せる
            </p>
          ) : null}

          {profile.considerations ? (
            <div className="rounded-xl bg-slate-50 px-3 py-2.5">
              <span className="text-xs font-medium text-slate-500">配慮事項</span>
              <p className="whitespace-pre-wrap text-sm text-slate-700">
                {profile.considerations}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
