import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createGroup, joinGroup } from "./actions";
import BottomNav from "@/components/BottomNav";
import AppHeader from "@/components/AppHeader";
import { listFriends } from "../friends-actions";

function fmtTime(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
    : `${d.getMonth() + 1}/${d.getDate()}`;
}

export default async function GroupsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; new?: string }>;
}) {
  const { error, new: showNew } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: groups } = await supabase
    .from("trip_groups")
    .select("id, name")
    .order("created_at", { ascending: false });

  // Latest message per group for the LINE-style preview line.
  const { data: recentMsgs } = await supabase
    .from("messages")
    .select("group_id, content, created_at, is_ai")
    .order("created_at", { ascending: false });
  const lastByGroup = new Map<
    string,
    { content: string; created_at: string; is_ai: boolean }
  >();
  for (const m of recentMsgs ?? []) {
    if (!lastByGroup.has(m.group_id)) {
      lastByGroup.set(m.group_id, {
        content: m.content,
        created_at: m.created_at,
        is_ai: !!m.is_ai,
      });
    }
  }

  // Friends the user can invite from the create form.
  const friends = showNew === "1" ? await listFriends() : [];

  return (
    <div className="mx-auto min-h-screen max-w-md bg-white pb-20">
      <AppHeader
        title="トーク"
        right={
          <Link
            href="/groups?new=1"
            aria-label="新規作成"
            className="text-2xl leading-none text-[#06C755]"
          >
            ＋
          </Link>
        }
      />

      {error ? (
        <p className="m-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600 ring-1 ring-rose-100">
          {error}
        </p>
      ) : null}

      {/* Talk list — tap a group to open its chat */}
      <ul className="divide-y divide-slate-100">
        {groups && groups.length > 0 ? (
          groups.map((g) => {
            const last = lastByGroup.get(g.id);
            return (
              <li key={g.id}>
                <Link
                  href={`/groups/${g.id}/chat`}
                  className="flex items-center gap-3.5 px-4 py-3.5 active:bg-slate-50"
                >
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#06C755] text-xl font-bold text-white">
                    {g.name.charAt(0)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-base font-semibold text-slate-800">
                        {g.name}
                      </p>
                      {last ? (
                        <span className="shrink-0 text-xs text-slate-400">
                          {fmtTime(last.created_at)}
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-sm text-slate-500">
                      {last
                        ? `${last.is_ai ? "🤖 " : ""}${last.content}`
                        : "タップして相談を始める"}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })
        ) : (
          <li className="px-6 py-16 text-center text-sm text-slate-400">
            まだトークがありません。
            <br />
            右上の「＋」から作成できます。
          </li>
        )}
      </ul>

      {/* Create / Join — only when opened via the header "＋" (?new=1) */}
      {showNew === "1" ? (
        <div className="mt-2 border-t border-slate-100 p-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-bold text-slate-700">新規作成 / 参加</p>
            <Link
              href="/groups"
              className="text-sm font-semibold text-slate-400"
            >
              ✕ 閉じる
            </Link>
          </div>

          <div className="space-y-4">
            <form
              action={createGroup}
              className="space-y-2 rounded-2xl bg-slate-50 p-4"
            >
              <p className="text-xs font-semibold text-slate-500">
                グループを作る（名前だけでOK）
              </p>
              <input
                name="name"
                required
                placeholder="グループ名（例：ゼミ旅行）"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#06C755]"
              />

              <div className="rounded-xl bg-white p-3 ring-1 ring-slate-100">
                <p className="mb-2 text-[11px] font-semibold text-slate-500">
                  このメンバーも追加
                </p>
                {friends.length === 0 ? (
                  <p className="text-[11px] text-slate-400">
                    フレンドを追加すると、ここから招待できます。
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {friends.map((f) => (
                      <label
                        key={f.id}
                        className="flex items-center gap-2.5 text-sm text-slate-700"
                      >
                        <input
                          type="checkbox"
                          name="friend_ids"
                          value={f.id}
                          className="h-4 w-4 accent-[#06C755]"
                        />
                        {f.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={f.avatar_url}
                            alt={f.display_name}
                            className="h-7 w-7 rounded-full object-cover ring-1 ring-slate-200"
                          />
                        ) : (
                          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#06C755] text-xs font-bold text-white">
                            {(f.display_name || "?").charAt(0)}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate">
                          {f.display_name || "名無し"}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <button className="w-full rounded-xl bg-[#06C755] px-4 py-2.5 text-sm font-bold text-white">
                作成してトークを開く
              </button>
              <p className="text-[11px] text-slate-400">
                作成後、チャットで進行役のAIが日程などを聞いていきます。
              </p>
            </form>

            <form
              action={joinGroup}
              className="space-y-2 rounded-2xl bg-slate-50 p-4"
            >
              <p className="text-xs font-semibold text-slate-500">
                招待コードで参加
              </p>
              <div className="flex gap-2">
                <input
                  name="code"
                  required
                  placeholder="招待コード"
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#06C755]"
                />
                <button className="rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-[#06C755] ring-1 ring-[#06C755]">
                  参加
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      <BottomNav />
    </div>
  );
}
