import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { leaveGroup } from "../actions";
import { tallyItem, type Stance } from "@/lib/tally";
import AppHeader from "@/components/AppHeader";
import MapView, { type MapPoint } from "@/components/MapView";
import { proposeMeetingStation } from "@/lib/geo";
import TransportPlanner from "./TransportPlanner";
import type { TransportPlan } from "@/lib/transport";
import TaskManager from "./TaskManager";

const TYPE_EMOJI: Record<string, string> = {
  place: "📍",
  date: "📅",
  budget: "💰",
  transport: "🚃",
  other: "✨",
};

export default async function GroupDetailPage({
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

  const { data: group } = await supabase
    .from("trip_groups")
    .select("*")
    .eq("id", id)
    .single();
  if (!group)
    redirect("/groups?error=" + encodeURIComponent("グループが見つかりません"));

  const { data: members } = await supabase
    .from("group_members")
    .select("user_id, role")
    .eq("group_id", id);
  const ids = (members ?? []).map((m) => m.user_id);
  const memberCount = members?.length ?? 0;

  const { data: profiles } = await supabase
    .from("profiles")
    .select(
      "id, display_name, avatar_url, nearest_station, nearest_station_lat, nearest_station_lng, has_car",
    )
    .in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  const profileById = new Map((profiles ?? []).map((p) => [p.id, p]));

  // Transport plan (mode + computed station / car route).
  const { data: transport } = await supabase
    .from("group_transport")
    .select("mode, car_source, car_owner, plan")
    .eq("group_id", id)
    .maybeSingle();
  const transportMembers = (profiles ?? []).map((p) => ({
    userId: p.id,
    name: p.display_name || "メンバー",
    hasCar: !!p.has_car,
  }));

  // Propose a fair meeting station from members' registered nearest stations.
  const stationMembers = (profiles ?? [])
    .filter(
      (p) =>
        typeof p.nearest_station_lat === "number" &&
        typeof p.nearest_station_lng === "number",
    )
    .map((p) => ({
      label: p.display_name || p.nearest_station || "メンバー",
      lat: p.nearest_station_lat as number,
      lng: p.nearest_station_lng as number,
    }));
  const meeting =
    stationMembers.length >= 2
      ? await proposeMeetingStation(stationMembers)
      : null;

  // Personal tasks/持ち物 (who's bringing/arranging what for this trip).
  const { data: tasks } = await supabase
    .from("member_tasks")
    .select("id, user_id, title, done, due_date")
    .eq("group_id", id)
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true });
  const taskMembers = (profiles ?? []).map((p) => ({
    id: p.id,
    name: p.display_name || "メンバー",
  }));

  // AI-inferred preferences per member (learned from the chat).
  const { data: prefs } = await supabase
    .from("member_prefs")
    .select("user_id, label")
    .eq("group_id", id);
  const prefsByUser = new Map<string, string[]>();
  for (const p of prefs ?? []) {
    const arr = prefsByUser.get(p.user_id) ?? [];
    arr.push(p.label);
    prefsByUser.set(p.user_id, arr);
  }

  const { data: items } = await supabase
    .from("decision_items")
    .select("id, type, title, status, chosen_option_id")
    .eq("group_id", id)
    .order("created_at", { ascending: true });
  const itemIds = (items ?? []).map((i) => i.id);
  const placeItemIds = new Set(
    (items ?? []).filter((i) => i.type === "place").map((i) => i.id),
  );

  const { data: options } = await supabase
    .from("item_options")
    .select("id, item_id, label, meta")
    .in("item_id", itemIds.length ? itemIds : ["00000000-0000-0000-0000-000000000000"]);
  const optionsByItem = new Map<string, { id: string; label: string }[]>();
  const labelById = new Map<string, string>();
  const mapPoints: MapPoint[] = [];
  for (const o of options ?? []) {
    const arr = optionsByItem.get(o.item_id) ?? [];
    arr.push({ id: o.id, label: o.label });
    optionsByItem.set(o.item_id, arr);
    labelById.set(o.id, o.label);
    const meta = (o.meta ?? {}) as { lat?: number; lng?: number };
    if (
      placeItemIds.has(o.item_id) &&
      typeof meta.lat === "number" &&
      typeof meta.lng === "number"
    ) {
      mapPoints.push({ label: o.label, lat: meta.lat, lng: meta.lng });
    }
  }

  const { data: responses } = await supabase
    .from("item_responses")
    .select("item_id, user_id, option_id, stance")
    .in("item_id", itemIds.length ? itemIds : ["00000000-0000-0000-0000-000000000000"]);
  const responsesByItem = new Map<
    string,
    { user_id: string; option_id: string | null; stance: Stance }[]
  >();
  for (const r of responses ?? []) {
    const arr = responsesByItem.get(r.item_id) ?? [];
    arr.push({
      user_id: r.user_id,
      option_id: r.option_id,
      stance: r.stance as Stance,
    });
    responsesByItem.set(r.item_id, arr);
  }

  const isOwner = group.owner_id === user.id;

  return (
    <div className="mx-auto min-h-screen max-w-md bg-[#f7f8fa]">
      <AppHeader title="グループ情報" back={`/groups/${id}/chat`} />

      <div className="space-y-3 p-4">
        {/* Primary destinations */}
        <div className="grid grid-cols-2 gap-3">
          <Link
            href={`/groups/${group.id}/chat`}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-[#06C755] px-4 py-4 text-base font-bold text-white shadow-sm active:scale-[0.98]"
          >
            💬 トーク
          </Link>
          <Link
            href={`/groups/${group.id}/shiori`}
            className="flex items-center justify-center gap-1.5 rounded-2xl bg-white px-4 py-4 text-base font-bold text-[#06C755] shadow-sm ring-1 ring-[#06C755] active:scale-[0.98]"
          >
            🧾 しおり
          </Link>
        </div>

        {/* Candidate spots map */}
        {mapPoints.length > 0 ? (
          <div className="rounded-2xl bg-white p-2 shadow-sm">
            <MapView points={mapPoints} />
            <p className="px-2 pb-1 pt-1.5 text-xs text-slate-400">
              📍 候補スポット {mapPoints.length}件
            </p>
          </div>
        ) : null}

        {/* Decision status (read-only — voting happens in the chat polls) */}
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-700">決めごと</h2>
            <Link
              href={`/groups/${group.id}/chat`}
              className="text-sm font-bold text-[#06C755]"
            >
              トークで投票 →
            </Link>
          </div>
          {items && items.length > 0 ? (
            <ul className="mt-3 space-y-2">
              {items.map((it) => {
                const opts = optionsByItem.get(it.id) ?? [];
                const resp = responsesByItem.get(it.id) ?? [];
                const t = tallyItem(memberCount, opts, resp);
                const decided = it.status === "decided";
                const chosen = it.chosen_option_id
                  ? (labelById.get(it.chosen_option_id) ?? null)
                  : null;
                return (
                  <li
                    key={it.id}
                    className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2.5"
                  >
                    <span className="text-xl">
                      {TYPE_EMOJI[it.type] ?? "✨"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">
                        {it.title}
                      </p>
                      <p className="text-xs text-slate-500">
                        {decided
                          ? `✓ ${chosen ?? t.leader?.label ?? "確定"}`
                          : t.leader
                            ? `第一候補「${t.leader.label}」`
                            : "候補まち"}
                        ・回答 {t.respondentCount}/{t.memberCount}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        decided
                          ? "bg-[#06C755]/10 text-[#06C755]"
                          : t.quorumMet
                            ? "bg-amber-100 text-amber-700"
                            : "bg-slate-200 text-slate-500"
                      }`}
                    >
                      {decided ? "確定" : t.quorumMet ? "確定可" : "検討中"}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 rounded-xl bg-slate-50 px-3 py-3 text-sm text-slate-400">
              トークで相談すると、AIが自動で決めごとを整理します ✨
            </p>
          )}
        </div>

        {/* Members */}
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="text-base font-semibold text-slate-700">
            メンバー（{memberCount}人）
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            🤖 好みはトークの会話からAIが自動で学びます
          </p>
          <ul className="mt-2 space-y-2">
            {(members ?? []).map((m) => {
              const p = profileById.get(m.user_id);
              const tags = prefsByUser.get(m.user_id) ?? [];
              return (
                <li key={m.user_id} className="flex items-start gap-2.5 py-1">
                  <Link href={`/profile/${m.user_id}`} className="shrink-0">
                    {p?.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={p.avatar_url}
                        alt=""
                        className="h-9 w-9 rounded-full object-cover"
                      />
                    ) : (
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 text-base font-bold text-slate-600">
                        {(p?.display_name || "?").charAt(0)}
                      </span>
                    )}
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/profile/${m.user_id}`}
                        className="text-sm font-medium text-slate-800 hover:underline"
                      >
                        {p?.display_name || "（名前未設定）"}
                      </Link>
                      {m.role === "owner" ? (
                        <span className="rounded bg-[#06C755]/10 px-1.5 py-0.5 text-[11px] text-[#06C755]">
                          幹事
                        </span>
                      ) : null}
                    </div>
                    {tags.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {tags.map((t) => (
                          <span
                            key={t}
                            className="rounded-full bg-[#06C755]/10 px-2 py-0.5 text-[11px] text-[#06C755]"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Personal tasks/持ち物 — who's bringing or arranging what */}
        {taskMembers.length > 0 ? (
          <TaskManager
            groupId={group.id}
            members={taskMembers}
            initialTasks={tasks ?? []}
          />
        ) : null}

        {/* Transport — mode + computed station / car pickup route */}
        <TransportPlanner
          groupId={group.id}
          mode={transport?.mode ?? null}
          carSource={transport?.car_source ?? null}
          carOwner={transport?.car_owner ?? null}
          plan={(transport?.plan as TransportPlan | null) ?? null}
          members={transportMembers}
        />

        {/* Meeting station — fair midpoint from members' nearest stations */}
        {meeting ? (
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="text-base font-semibold text-slate-700">
              🚉 集合駅の提案
            </h2>
            <p className="mt-2 rounded-xl bg-[#06C755]/10 px-3 py-2.5 text-center text-lg font-bold text-[#06C755]">
              {meeting.station.name}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              みんなの最寄駅からいちばん公平な集合地点です。
            </p>
            <ul className="mt-2 space-y-1">
              {meeting.legs.map((l) => (
                <li
                  key={l.label}
                  className="flex items-center justify-between text-sm text-slate-600"
                >
                  <span className="truncate">{l.label}</span>
                  <span className="shrink-0 font-medium text-slate-500">
                    {l.minutes != null ? `約${l.minutes}分` : "—"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : stationMembers.length < 2 ? (
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="text-base font-semibold text-slate-700">
              🚉 集合駅の提案
            </h2>
            <p className="mt-1.5 text-xs text-slate-400">
              メンバーがプロフィールに最寄駅を登録すると、いちばん公平な集合駅と
              各自の所要時間を自動で提案します（2人以上で表示）。
            </p>
          </div>
        ) : null}

        {/* Invite */}
        <div className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="text-base font-semibold text-slate-700">招待コード</h2>
          <p className="mt-1 text-sm text-slate-400">
            共有すると、友達がこのグループに参加できます。
          </p>
          <code className="mt-2 block select-all rounded-xl bg-slate-50 px-3 py-3 text-center font-mono text-xl tracking-widest text-slate-700">
            {group.invite_code}
          </code>
        </div>

        {!isOwner ? (
          <form action={leaveGroup} className="pb-4 text-center">
            <input type="hidden" name="group_id" value={group.id} />
            <button className="text-sm text-rose-500">
              このグループから抜ける
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
