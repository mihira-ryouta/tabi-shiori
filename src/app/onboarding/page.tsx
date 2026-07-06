import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { saveOnboarding } from "./actions";
import OnboardingChat from "./OnboardingChat";
import StationPicker from "@/components/StationPicker";

const AGE_BANDS = ["10代", "20代", "30代", "40代", "50代", "60代以上"];
const DEPARTURE_PREFS = [
  { value: "early", label: "早めに出発したい" },
  { value: "", label: "こだわらない" },
  { value: "late", label: "ゆっくりめでOK" },
];

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, age_band, nearest_station, departure_pref")
    .eq("id", user.id)
    .single();

  return (
    <div className="mx-auto min-h-screen max-w-md bg-gradient-to-b from-[#eafaf0] to-[#f7f8fa]">
      <div className="p-6">
        <div className="mt-6 text-center">
          <p className="text-5xl">🧳</p>
          <h1 className="mt-3 text-2xl font-extrabold text-slate-800">
            ようこそ！
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            はじめに、あなたのことを少しだけ教えてね。
            <br />
            旅の提案がぐっと良くなります ✨
          </p>
        </div>

        {error ? (
          <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600 ring-1 ring-rose-100">
            {error}
          </p>
        ) : null}

        <form action={saveOnboarding} className="mt-8 space-y-6">
          {/* Considerations via AI chat (editable summary submits with form) */}
          <div>
            <label className="text-sm font-bold text-slate-700">
              配慮事項をAIと会話して登録
            </label>
            <p className="mb-2 mt-0.5 text-xs text-slate-500">
              苦手なこと・体調・食事制限などをチャットで話すと、AIが要約します。最後に自由に修正できます。
            </p>
            <OnboardingChat />
          </div>

          <div>
            <label className="text-sm font-bold text-slate-700">
              ニックネーム
            </label>
            <input
              name="display_name"
              defaultValue={profile?.display_name ?? ""}
              required
              maxLength={40}
              placeholder="たろう"
              className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base outline-none focus:border-[#06C755]"
            />
          </div>

          <div>
            <label className="text-sm font-bold text-slate-700">年代</label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {AGE_BANDS.map((a) => (
                <label key={a} className="cursor-pointer">
                  <input
                    type="radio"
                    name="age_band"
                    value={a}
                    defaultChecked={profile?.age_band === a}
                    required
                    className="peer sr-only"
                  />
                  <span className="block rounded-xl bg-white px-2 py-3 text-center text-sm text-slate-600 ring-1 ring-slate-200 peer-checked:bg-[#06C755] peer-checked:text-white peer-checked:ring-[#06C755]">
                    {a}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="text-sm font-bold text-slate-700">
              最寄駅
              <span className="ml-1 text-xs font-normal text-slate-400">
                （任意・集合場所の提案に使います）
              </span>
            </label>
            <div className="mt-2">
              <StationPicker
                defaultName={profile?.nearest_station ?? ""}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base outline-none focus:border-[#06C755]"
              />
            </div>
          </div>

          <div>
            <label className="text-sm font-bold text-slate-700">
              集合時間の希望
              <span className="ml-1 text-xs font-normal text-slate-400">
                （任意・集合時間の提案に使います）
              </span>
            </label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {DEPARTURE_PREFS.map((p) => (
                <label key={p.value} className="cursor-pointer">
                  <input
                    type="radio"
                    name="departure_pref"
                    value={p.value}
                    defaultChecked={(profile?.departure_pref ?? "") === p.value}
                    className="peer sr-only"
                  />
                  <span className="block rounded-xl bg-white px-2 py-3 text-center text-xs text-slate-600 ring-1 ring-slate-200 peer-checked:bg-[#06C755] peer-checked:text-white peer-checked:ring-[#06C755]">
                    {p.label}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <button className="w-full rounded-xl bg-[#06C755] px-4 py-3.5 text-base font-bold text-white shadow-sm active:scale-[0.98]">
            はじめる →
          </button>
        </form>
      </div>
    </div>
  );
}
