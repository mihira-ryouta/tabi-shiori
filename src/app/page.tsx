import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import BottomNav from "@/components/BottomNav";
import AppHeader from "@/components/AppHeader";
import HomeTaskList, { type HomeTask } from "./HomeTaskList";

export default async function Home() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, age_band")
    .eq("id", user.id)
    .single();

  // First-time users complete onboarding (age etc.) before entering the app.
  if (!profile?.age_band) redirect("/onboarding");

  const { data: groups } = await supabase
    .from("trip_groups")
    .select("id")
    .limit(1);

  // This member's own not-yet-done tasks across all their trips, soonest first.
  const { data: taskRows } = await supabase
    .from("member_tasks")
    .select("id, group_id, title, due_date, trip_groups(name)")
    .eq("user_id", user.id)
    .eq("done", false)
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });
  type TaskRow = {
    id: string;
    group_id: string;
    title: string;
    due_date: string | null;
    trip_groups: { name: string } | { name: string }[] | null;
  };
  const myTasks: HomeTask[] = ((taskRows ?? []) as TaskRow[]).map((t) => {
    const tg = Array.isArray(t.trip_groups) ? t.trip_groups[0] : t.trip_groups;
    return {
      id: t.id,
      group_id: t.group_id,
      title: t.title,
      due_date: t.due_date,
      group_name: tg?.name ?? "旅行",
    };
  });

  return (
    <div className="mx-auto min-h-screen max-w-md bg-[#f7f8fa] pb-20">
      <AppHeader title="ホーム" />

      <div className="p-4">
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#06C755] text-lg font-bold text-white">
              {(profile?.display_name || user.email || "?").charAt(0)}
            </div>
            <div>
              <p className="text-xs text-slate-400">ようこそ</p>
              <p className="font-semibold text-slate-800">
                {profile?.display_name || user.email}
                {profile?.age_band ? (
                  <span className="ml-2 text-xs font-normal text-slate-400">
                    {profile.age_band}
                  </span>
                ) : null}
              </p>
            </div>
          </div>
        </div>

        <HomeTaskList initial={myTasks} />

        <div className="mt-4 grid grid-cols-1 gap-3">
          <Link
            href="/groups"
            className="flex items-center justify-between rounded-2xl bg-white p-4 shadow-sm"
          >
            <span className="flex items-center gap-3">
              <span className="text-2xl">💬</span>
              <span>
                <span className="block font-semibold text-slate-800">
                  トーク
                </span>
                <span className="block text-xs text-slate-400">
                  {groups && groups.length > 0
                    ? "旅グループで相談を始める"
                    : "最初の旅グループを作る"}
                </span>
              </span>
            </span>
            <span className="text-slate-300">›</span>
          </Link>

          <Link
            href="/profile"
            className="flex items-center justify-between rounded-2xl bg-white p-4 shadow-sm"
          >
            <span className="flex items-center gap-3">
              <span className="text-2xl">👤</span>
              <span className="font-semibold text-slate-800">プロフィール</span>
            </span>
            <span className="text-slate-300">›</span>
          </Link>
        </div>
      </div>

      <BottomNav />
    </div>
  );
}
