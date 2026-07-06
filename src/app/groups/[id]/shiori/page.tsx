import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { tallyItem, CONFIDENCE_LABEL, type Stance } from "@/lib/tally";
import { buildItinerary, type ItemWithTally } from "@/lib/itinerary";
import { decideItem, reopenItem, setDeadline } from "../decide-actions";
import AppHeader from "@/components/AppHeader";
import MapView, { type MapPoint } from "@/components/MapView";

const TYPE_LABEL: Record<string, string> = {
  place: "行き先",
  date: "日程",
  budget: "予算",
  transport: "交通",
  other: "その他",
};

const CONF_STYLE: Record<string, string> = {
  high: "bg-[#06C755]/10 text-[#06C755]",
  mid: "bg-amber-100 text-amber-700",
  low: "bg-slate-100 text-slate-500",
};

const CONF_EMOJI: Record<string, string> = { high: "🟢", mid: "🟡", low: "⚪" };

const TYPE_EMOJI: Record<string, string> = {
  place: "📍",
  date: "📅",
  budget: "💰",
  transport: "🚃",
  other: "✨",
};

const TYPE_TINT: Record<string, string> = {
  place: "bg-rose-50",
  date: "bg-sky-50",
  budget: "bg-amber-50",
  transport: "bg-violet-50",
  other: "bg-slate-50",
};

function fmtDeadline(d: string) {
  const dt = new Date(d);
  return `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
}

export default async function ShioriPage({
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
    .select("id, name, destination, start_date, end_date")
    .eq("id", id)
    .single();
  if (!group) redirect("/groups?error=" + encodeURIComponent("グループが見つかりません"));

  const { data: members } = await supabase
    .from("group_members")
    .select("user_id, joined_at")
    .eq("group_id", id);
  const memberCount = members?.length ?? 0;
  // Most recent join — used to flag decisions made before someone joined.
  const newestJoin = (members ?? []).reduce<string | null>(
    (max, m) => (!max || m.joined_at > max ? m.joined_at : max),
    null,
  );

  const { data: items } = await supabase
    .from("decision_items")
    .select("id, type, title, status, chosen_option_id, deadline, decided_at")
    .eq("group_id", id)
    .order("created_at", { ascending: true });
  const itemIds = (items ?? []).map((i) => i.id);

  const { data: options } = await supabase
    .from("item_options")
    .select("id, item_id, label, meta")
    .in("item_id", itemIds.length ? itemIds : ["00000000-0000-0000-0000-000000000000"]);
  const optsByItem = new Map<string, { id: string; label: string }[]>();
  const labelById = new Map<string, string>();
  const metaById = new Map<string, { lat?: number; lng?: number }>();
  for (const o of options ?? []) {
    const arr = optsByItem.get(o.item_id) ?? [];
    arr.push({ id: o.id, label: o.label });
    optsByItem.set(o.item_id, arr);
    labelById.set(o.id, o.label);
    metaById.set(o.id, (o.meta ?? {}) as { lat?: number; lng?: number });
  }

  const { data: responses } = await supabase
    .from("item_responses")
    .select("item_id, user_id, option_id, stance")
    .in("item_id", itemIds.length ? itemIds : ["00000000-0000-0000-0000-000000000000"]);
  const respByItem = new Map<
    string,
    { user_id: string; option_id: string | null; stance: Stance }[]
  >();
  for (const r of responses ?? []) {
    const arr = respByItem.get(r.item_id) ?? [];
    arr.push({ user_id: r.user_id, option_id: r.option_id, stance: r.stance as Stance });
    respByItem.set(r.item_id, arr);
  }

  const now = new Date();
  const rows = (items ?? []).map((it) => {
    const opts = optsByItem.get(it.id) ?? [];
    const tally = tallyItem(memberCount, opts, respByItem.get(it.id) ?? []);
    const decided = it.status === "decided";
    const chosenLabel = it.chosen_option_id
      ? (labelById.get(it.chosen_option_id) ?? null)
      : null;
    const overdue =
      !!it.deadline && new Date(it.deadline) < now && !decided;
    // A decided item is worth revisiting when someone joined after it was fixed.
    const reviewable =
      decided && !!it.decided_at && !!newestJoin && newestJoin > it.decided_at;
    return { it, opts, tally, decided, chosenLabel, overdue, reviewable };
  });
  const reviewCount = rows.filter((r) => r.reviewable).length;

  const withTally: ItemWithTally[] = rows.map((r) => ({
    id: r.it.id,
    type: r.it.type,
    title: r.it.title,
    optionCount: r.opts.length,
    tally: r.tally,
    status: r.it.status,
    chosenLabel: r.chosenLabel,
  }));
  // Map pins for place decisions — chosen option when decided, otherwise the
  // current leader. Coordinates were geocoded into item_options.meta at
  // extraction time (see syncDecisions), so no API call is needed here.
  const mapPoints: MapPoint[] = [];
  for (const r of rows) {
    if (r.it.type !== "place") continue;
    const optId = r.decided ? r.it.chosen_option_id : r.tally.leader?.id;
    if (!optId) continue;
    const m = metaById.get(optId);
    const label = r.decided ? r.chosenLabel : (r.tally.leader?.label ?? null);
    if (m && typeof m.lat === "number" && typeof m.lng === "number" && label) {
      mapPoints.push({ label, lat: m.lat, lng: m.lng });
    }
  }
  const decidedPins = rows.filter(
    (r) => r.it.type === "place" && r.decided,
  ).length;

  const itinerary = buildItinerary(withTally);
  const naLeaderId = itinerary.nextAction
    ? rows.find((r) => r.it.id === itinerary.nextAction!.itemId)?.tally.leader?.id
    : undefined;

  const donePct = itinerary.totalCount
    ? Math.round((itinerary.decidedCount / itinerary.totalCount) * 100)
    : 0;

  return (
    <div className="mx-auto min-h-screen max-w-md bg-gradient-to-b from-[#eafaf0] via-[#f7f8fa] to-[#f7f8fa]">
      <AppHeader
        title="旅のしおり"
        back={`/groups/${id}/chat`}
        right={
          <Link
            href={`/groups/${id}`}
            aria-label="グループ情報"
            className="pr-1 text-xl text-slate-500"
          >
            ☰
          </Link>
        }
      />

      <div className="space-y-4 p-4">
        {/* Cover — travel ticket */}
        <div className="overflow-hidden rounded-3xl shadow-lg shadow-[#06C755]/20">
          <div className="bg-gradient-to-br from-[#06C755] to-[#38d17f] p-6 text-white">
            <p className="text-[11px] font-semibold tracking-[0.25em] text-white/80">
              🎫 TABI-SHIORI
            </p>
            <h1 className="mt-2 text-2xl font-extrabold leading-tight">
              {group.name}
            </h1>
            <p className="mt-1.5 text-sm text-white/90">
              {group.destination ? `📍 ${group.destination}　` : ""}
              {group.start_date && group.end_date
                ? `🗓 ${group.start_date} 〜 ${group.end_date}`
                : group.destination
                  ? ""
                  : "行き先も日程も、これから決めよう ✈️"}
            </p>
          </div>
          {/* perforated stub */}
          <div className="border-t-2 border-dashed border-white/40 bg-gradient-to-br from-[#06C755] to-[#38d17f] px-6 pb-6 pt-4 text-white">
            <div className="flex items-center justify-between">
              <span className="rounded-full bg-white/95 px-3 py-1 text-xs font-bold text-[#06C755]">
                {CONF_EMOJI[itinerary.overallConfidence]} 確度{" "}
                {CONFIDENCE_LABEL[itinerary.overallConfidence]}
              </span>
              <span className="text-sm font-semibold text-white/95">
                確定 {itinerary.decidedCount}/{itinerary.totalCount}
              </span>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/25">
              <div
                className="h-full rounded-full bg-white transition-all"
                style={{ width: `${donePct}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-white/80">
              🗂 代替案 {itinerary.alternativesCount}件を温存中
            </p>
          </div>
        </div>

        {/* New-member review banner (plans stay fixed unless re-opened) */}
        {reviewCount > 0 ? (
          <div className="rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
            <p className="text-sm font-bold text-amber-800">
              🆕 新しいメンバーが参加しました
            </p>
            <p className="mt-1 text-xs text-amber-700">
              すでに決まった{reviewCount}件は、そのままでも大丈夫です。新メンバーの希望も入れたい場合は、各項目の「見直す」から再投票できます。
            </p>
          </div>
        ) : null}

        {/* Trip map — decided (or leading) places pinned */}
        {mapPoints.length > 0 ? (
          <div className="overflow-hidden rounded-3xl bg-white p-2 shadow-sm">
            <MapView points={mapPoints} />
            <p className="px-2 pb-1 pt-2 text-xs text-slate-400">
              🗺 旅の地図 — {mapPoints.length}スポット
              {decidedPins > 0
                ? `（確定 ${decidedPins}件）`
                : "（まだ第一候補です）"}
            </p>
          </div>
        ) : null}

        {/* Next action — 人間に渡すのは常に1つ */}
        {itinerary.nextAction ? (
          <div className="rounded-3xl bg-white p-5 shadow-sm ring-2 ring-[#06C755]/25">
            <p className="flex items-center gap-1.5 text-sm font-bold text-[#06C755]">
              <span className="text-lg">👉</span> 次にやること（まずこれだけ）
            </p>
            <p className="mt-1.5 text-base font-bold text-slate-800">
              {itinerary.nextAction.kind === "confirm"
                ? `「${itinerary.nextAction.title}」を確定する`
                : `「${itinerary.nextAction.title}」の投票を集める`}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {itinerary.nextAction.reason}
            </p>
            {itinerary.nextAction.kind === "confirm" ? (
              <form action={decideItem} className="mt-3">
                <input type="hidden" name="group_id" value={group.id} />
                <input type="hidden" name="item_id" value={itinerary.nextAction.itemId} />
                <input type="hidden" name="option_id" value={naLeaderId ?? ""} />
                <button className="rounded-xl bg-[#06C755] px-5 py-2.5 text-sm font-bold text-white shadow-sm active:scale-[0.98]">
                  この案で確定する ✓
                </button>
              </form>
            ) : (
              <a
                href={`/groups/${group.id}/chat`}
                className="mt-3 inline-block rounded-xl bg-[#06C755]/10 px-5 py-2.5 text-sm font-bold text-[#06C755] active:scale-[0.98]"
              >
                トークで投票へ →
              </a>
            )}
          </div>
        ) : itinerary.lines.length > 0 ? (
          <div className="rounded-3xl bg-gradient-to-br from-[#06C755]/10 to-amber-100/50 p-6 text-center ring-1 ring-[#06C755]/20">
            <p className="text-4xl">🎉</p>
            <p className="mt-1.5 text-base font-bold text-[#06C755]">
              ぜんぶ決まりました！
            </p>
            <p className="mt-0.5 text-sm text-slate-500">よい旅を ✈️</p>
          </div>
        ) : null}

        {/* Plan cards */}
        {rows.length > 0 ? (
          <div className="space-y-3">
            {rows.map(({ it, tally, decided, chosenLabel, overdue, reviewable }) => {
              const shown = decided
                ? chosenLabel
                : (tally.leader?.label ?? null);
              const conf = decided ? "high" : tally.confidence;
              const canDecide = !decided && tally.quorumMet;
              return (
                <div
                  key={it.id}
                  className={`rounded-3xl bg-white p-4 shadow-sm ${decided ? "ring-2 ring-[#06C755]/30" : ""}`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl ${TYPE_TINT[it.type] ?? "bg-slate-50"}`}
                    >
                      {TYPE_EMOJI[it.type] ?? "✨"}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-slate-400">
                        {TYPE_LABEL[it.type] ?? it.type}
                      </p>
                      <p className="truncate text-lg font-bold text-slate-800">
                        {shown ?? "— 未定 —"}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${CONF_STYLE[conf]}`}
                        >
                          {decided
                            ? "✓ 確定"
                            : canDecide
                              ? "確定できる"
                              : "検討中"}
                        </span>
                        <span className="text-xs text-slate-400">
                          回答 {tally.respondentCount}/{tally.memberCount}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Deadline row */}
                  {!decided ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                      {it.deadline ? (
                        <span
                          className={overdue ? "text-rose-500" : "text-slate-400"}
                        >
                          ⏰ 締切 {fmtDeadline(it.deadline)}
                          {overdue ? "（超過）" : ""}
                        </span>
                      ) : null}
                      <form action={setDeadline} className="flex items-center gap-1">
                        <input type="hidden" name="group_id" value={group.id} />
                        <input type="hidden" name="item_id" value={it.id} />
                        <input
                          type="datetime-local"
                          name="deadline"
                          className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-500"
                        />
                        <button className="rounded-lg bg-slate-100 px-3 py-1 text-xs text-slate-500">
                          締切設定
                        </button>
                      </form>
                    </div>
                  ) : null}

                  {/* New member joined after this was decided → gentle nudge. */}
                  {reviewable ? (
                    <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">
                      🆕 この決定のあとに参加したメンバーがいます。予定はそのままでもOKですが、必要なら見直せます。
                    </p>
                  ) : null}

                  {/* Actions */}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {decided ? (
                      <form action={reopenItem}>
                        <input type="hidden" name="group_id" value={group.id} />
                        <input type="hidden" name="item_id" value={it.id} />
                        <button
                          className={`rounded-xl px-4 py-2 text-sm active:scale-[0.98] ${
                            reviewable
                              ? "bg-amber-500 font-bold text-white"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {reviewable ? "見直す（再投票）" : "再検討する"}
                        </button>
                      </form>
                    ) : (
                      <>
                        {canDecide && tally.leader ? (
                          <form action={decideItem}>
                            <input type="hidden" name="group_id" value={group.id} />
                            <input type="hidden" name="item_id" value={it.id} />
                            <input
                              type="hidden"
                              name="option_id"
                              value={tally.leader.id}
                            />
                            <button className="rounded-xl bg-[#06C755] px-4 py-2 text-sm font-bold text-white shadow-sm active:scale-[0.98]">
                              「{tally.leader.label}」で確定
                            </button>
                          </form>
                        ) : null}
                        {overdue && tally.leader ? (
                          <form action={decideItem}>
                            <input type="hidden" name="group_id" value={group.id} />
                            <input type="hidden" name="item_id" value={it.id} />
                            <input
                              type="hidden"
                              name="option_id"
                              value={tally.leader.id}
                            />
                            <button className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-bold text-white active:scale-[0.98]">
                              締切超過→第一候補で確定
                            </button>
                          </form>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-3xl bg-white p-8 text-center shadow-sm">
            <p className="text-4xl">🧳</p>
            <p className="mt-2 text-sm text-slate-500">
              まだ決めごとがありません。
              <br />
              トークで相談すると、ここに
              <br />
              しおりが組み上がっていきます ✨
            </p>
            <a
              href={`/groups/${id}/chat`}
              className="mt-4 inline-block rounded-xl bg-[#06C755] px-5 py-2.5 text-sm font-bold text-white active:scale-[0.98]"
            >
              トークを開く →
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
