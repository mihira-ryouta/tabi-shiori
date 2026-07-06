"use client";

import { setTransport } from "./transport-actions";
import type { TransportPlan } from "@/lib/transport";

type Member = { userId: string; name: string; hasCar: boolean };

export default function TransportPlanner({
  groupId,
  mode,
  carSource,
  carOwner,
  plan,
  members,
}: {
  groupId: string;
  mode: string | null;
  carSource: string | null;
  carOwner: string | null;
  plan: TransportPlan | null;
  members: Member[];
}) {
  const modeBtn = (m: string, label: string, emoji: string) => (
    <form action={setTransport} className="flex-1">
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="mode" value={m} />
      {m === "car" ? (
        <input type="hidden" name="car_source" value={carSource || "rental"} />
      ) : null}
      <button
        className={`w-full rounded-xl px-3 py-2.5 text-sm font-bold transition ${
          mode === m
            ? "bg-[#06C755] text-white shadow-sm"
            : "bg-slate-100 text-slate-600"
        }`}
      >
        {emoji} {label}
      </button>
    </form>
  );

  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="text-base font-semibold text-slate-700">🚌 移動手段</h2>
      <p className="mt-1 text-xs text-slate-400">
        まず手段を選ぶと、集合駅や車のピックアップ経路を自動で組み立てます。
      </p>

      <div className="mt-3 flex gap-2">
        {modeBtn("train", "電車", "🚃")}
        {modeBtn("car", "車", "🚗")}
      </div>

      {/* Car options */}
      {mode === "car" ? (
        <div className="mt-3 space-y-2 rounded-xl bg-slate-50 p-3">
          <div className="flex gap-2">
            {(["owned", "rental"] as const).map((src) => (
              <form key={src} action={setTransport} className="flex-1">
                <input type="hidden" name="group_id" value={groupId} />
                <input type="hidden" name="mode" value="car" />
                <input type="hidden" name="car_source" value={src} />
                {src === "owned" ? (
                  <input
                    type="hidden"
                    name="car_owner"
                    value={carOwner || members.find((m) => m.hasCar)?.userId || ""}
                  />
                ) : null}
                <button
                  className={`w-full rounded-lg px-2 py-2 text-xs font-bold ${
                    carSource === src
                      ? "bg-[#06C755] text-white"
                      : "bg-white text-slate-600 ring-1 ring-slate-200"
                  }`}
                >
                  {src === "owned" ? "誰かの車" : "レンタカー"}
                </button>
              </form>
            ))}
          </div>

          {carSource === "owned" ? (
            <form action={setTransport} className="flex items-center gap-2">
              <input type="hidden" name="group_id" value={groupId} />
              <input type="hidden" name="mode" value="car" />
              <input type="hidden" name="car_source" value="owned" />
              <select
                name="car_owner"
                defaultValue={carOwner || ""}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
              >
                <option value="">車を出す人を選ぶ</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                    {m.hasCar ? "（車あり）" : ""}
                  </option>
                ))}
              </select>
              <button className="rounded-lg bg-[#06C755] px-3 py-1.5 text-xs font-bold text-white">
                設定
              </button>
            </form>
          ) : null}
        </div>
      ) : null}

      {/* Plan */}
      {plan?.mode === "train" ? (
        <div className="mt-3">
          <p className="rounded-xl bg-[#06C755]/10 px-3 py-2.5 text-center text-lg font-bold text-[#06C755]">
            🚉 {plan.station.name}
          </p>
          <p className="mt-1 text-xs text-slate-400">{plan.reason}</p>
          <ul className="mt-2 space-y-1">
            {plan.legs.map((l) => (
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
          {plan.alternatives.length > 0 ? (
            <p className="mt-2 text-[11px] text-slate-400">
              他の候補: {plan.alternatives.join(" / ")}
            </p>
          ) : null}
        </div>
      ) : null}

      {plan?.mode === "car" ? (
        <div className="mt-3">
          <ol className="relative space-y-2 border-l-2 border-[#06C755]/30 pl-4">
            <li className="text-sm">
              <span className="absolute -left-[7px] mt-1 h-3 w-3 rounded-full bg-[#06C755]" />
              <span className="font-bold text-slate-700">🚗 車を入手</span>
              <span className="ml-1 text-slate-500">{plan.acquisition.name}</span>
            </li>
            {plan.pickups.map((p) => (
              <li key={p.order} className="text-sm">
                <span className="absolute -left-[7px] mt-1 h-3 w-3 rounded-full bg-amber-400" />
                <span className="font-bold text-slate-700">
                  ピックアップ{p.order}
                </span>
                <span className="ml-1 text-slate-500">{p.point.name}</span>
                <span className="ml-1 text-xs text-slate-400">
                  （{p.members.join("・")}）
                  {p.driveFromPrevMin != null ? ` +${p.driveFromPrevMin}分` : ""}
                </span>
              </li>
            ))}
            {plan.destination ? (
              <li className="text-sm">
                <span className="absolute -left-[7px] mt-1 h-3 w-3 rounded-full bg-rose-400" />
                <span className="font-bold text-slate-700">🏁 目的地</span>
                <span className="ml-1 text-slate-500">{plan.destination.name}</span>
              </li>
            ) : null}
          </ol>
          <p className="mt-2 text-xs text-slate-400">{plan.note}</p>
          {plan.totalDriveMin != null ? (
            <p className="mt-1 text-xs font-medium text-slate-500">
              運転の合計目安: 約{plan.totalDriveMin}分
            </p>
          ) : null}
        </div>
      ) : null}

      {mode && !plan ? (
        <p className="mt-3 text-xs text-slate-400">
          メンバーがプロフィールに最寄駅を登録すると、経路を計算できます。
        </p>
      ) : null}
    </div>
  );
}
