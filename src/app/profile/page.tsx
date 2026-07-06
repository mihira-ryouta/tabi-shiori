import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signout } from "../login/actions";
import { updateProfile, deleteAccount } from "./actions";
import BottomNav from "@/components/BottomNav";
import AppHeader from "@/components/AppHeader";
import StationPicker from "@/components/StationPicker";

const AGE_BANDS = ["10代", "20代", "30代", "40代", "50代", "60代以上"];
const DEPARTURE_PREFS = [
  { value: "", label: "こだわらない" },
  { value: "early", label: "早めに出発したい" },
  { value: "late", label: "ゆっくりめでOK" },
];

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { ok, error } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  return (
    <div className="mx-auto min-h-screen max-w-md bg-[#f7f8fa] pb-20">
      <AppHeader title="プロフィール" />

      <div className="p-3">
        <form action={updateProfile} className="space-y-2.5 rounded-2xl bg-white p-4 shadow-sm">
          {/* Avatar + name, side by side to save vertical space */}
          <div className="mb-1 flex items-center gap-3">
            <label className="group relative shrink-0 cursor-pointer">
              {profile?.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profile.avatar_url}
                  alt="プロフィール写真"
                  className="h-14 w-14 rounded-full object-cover ring-2 ring-[#06C755]/30"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#06C755] text-xl font-bold text-white">
                  {(profile?.display_name || user.email || "?").charAt(0)}
                </div>
              )}
              <span className="absolute bottom-0 right-0 flex h-5 w-5 items-center justify-center rounded-full bg-white text-[10px] shadow ring-1 ring-slate-200">
                📷
              </span>
              <input
                type="file"
                name="avatar"
                accept="image/*"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-700">
                {profile?.display_name || "名無し"}
              </p>
              <p className="truncate text-xs text-slate-400">{user.email}</p>
            </div>
          </div>

          {ok ? (
            <p className="rounded-lg bg-emerald-50 px-3 py-1.5 text-xs text-emerald-700 ring-1 ring-emerald-100">
              保存しました。
            </p>
          ) : null}
          {error ? (
            <p className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs text-rose-600 ring-1 ring-rose-100">
              {error}
            </p>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-xs font-medium text-slate-500">表示名</span>
              <input
                name="display_name"
                defaultValue={profile?.display_name ?? ""}
                required
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#06C755] focus:bg-white"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-500">年齢帯</span>
              <select
                name="age_band"
                defaultValue={profile?.age_band ?? ""}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#06C755] focus:bg-white"
              >
                <option value="">未設定</option>
                {AGE_BANDS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-xs font-medium text-slate-500">最寄駅</span>
              <div className="mt-1">
                <StationPicker
                  defaultName={profile?.nearest_station ?? ""}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#06C755] focus:bg-white"
                />
              </div>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-500">集合時間の希望</span>
              <select
                name="departure_pref"
                defaultValue={profile?.departure_pref ?? ""}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#06C755] focus:bg-white"
              >
                {DEPARTURE_PREFS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
            <input
              type="checkbox"
              name="has_car"
              defaultChecked={!!profile?.has_car}
              className="h-4 w-4 accent-[#06C755]"
            />
            <span className="text-xs text-slate-600">
              🚗 車を出せる（移動手段の提案に使います）
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-500">配慮事項</span>
            <textarea
              name="considerations"
              defaultValue={profile?.considerations ?? ""}
              rows={2}
              placeholder="例：車酔いしやすい / 予算は控えめ希望 / 甲殻類アレルギー"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-[#06C755] focus:bg-white"
            />
          </label>

          <button className="w-full rounded-xl bg-[#06C755] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#05b34c]">
            保存する
          </button>
        </form>

        {/* Compact links row — friends + account, no inline scroll cost */}
        <div className="mt-2.5 divide-y divide-slate-100 rounded-2xl bg-white shadow-sm">
          <Link
            href="/profile/friends"
            className="flex items-center justify-between px-4 py-3 text-sm text-slate-700"
          >
            <span>👥 フレンド管理</span>
            <span className="text-slate-300">›</span>
          </Link>
          <details className="px-4 py-3">
            <summary className="cursor-pointer list-none text-sm text-rose-400">
              アカウントを削除
            </summary>
            <div className="mt-2.5 rounded-xl bg-rose-50 p-3 text-xs leading-relaxed text-rose-600">
              削除すると、プロフィール・参加グループ・発言などすべてのデータが
              <b>元に戻せない形で</b>消去されます。
            </div>
            <form action={deleteAccount} className="mt-2.5">
              <button className="w-full rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-bold text-white active:scale-[0.98]">
                完全に削除する
              </button>
            </form>
          </details>
        </div>

        <form action={signout} className="mt-2.5 text-center">
          <button className="text-xs text-slate-400">ログアウト</button>
        </form>
      </div>

      <BottomNav />
    </div>
  );
}
