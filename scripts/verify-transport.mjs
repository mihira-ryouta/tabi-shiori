// Transport plan storage: members can set the group's transport mode/plan,
// non-members cannot (RLS), and the has_car profile flag round-trips.

import { createClient } from "@supabase/supabase-js";

const url = "http://127.0.0.1:54321";
const anon =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
const mk = () => createClient(url, anon);
function ok(c, m) {
  if (!c) {
    console.error("❌", m);
    process.exit(1);
  }
  console.log("✓", m);
}
async function su(c, t) {
  const { data } = await c.auth.signUp({
    email: `tr_${t}_${Date.now()}@ex.com`,
    password: "password123",
    options: { data: { display_name: t } },
  });
  return data.user.id;
}

const A = mk();
const B = mk();
const C = mk();
const aId = await su(A, "A");
await su(B, "B");
await su(C, "C");

const { data: g } = await A.from("trip_groups")
  .insert({ name: "移動テスト", owner_id: aId })
  .select("id, invite_code")
  .single();
await B.rpc("join_group_by_code", { code: g.invite_code });

// has_car round-trips
await A.from("profiles").update({ has_car: true }).eq("id", aId);
const { data: pa } = await A.from("profiles").select("has_car").eq("id", aId).single();
ok(pa.has_car === true, "profiles.has_car を保存・取得できる");

// member sets transport plan
const plan = { mode: "car", source: "owned", pickups: [{ order: 1, point: { name: "渋谷駅" }, members: ["B"] }] };
const up = await A.from("group_transport").upsert(
  { group_id: g.id, mode: "car", car_source: "owned", car_owner: aId, plan },
  { onConflict: "group_id" },
);
ok(!up.error, "メンバーが移動手段プランを保存できる");

// member B reads it
const { data: gt } = await B.from("group_transport").select("mode, plan").eq("group_id", g.id).single();
ok(gt.mode === "car" && gt.plan.pickups[0].point.name === "渋谷駅", "プラン(jsonb)が往復する");

// non-member C cannot write or read
const cWrite = await C.from("group_transport").upsert(
  { group_id: g.id, mode: "train" },
  { onConflict: "group_id" },
);
ok(!!cWrite.error, "非メンバーは移動手段を書き換えられない(RLS)");
const { data: cRead } = await C.from("group_transport").select("mode").eq("group_id", g.id);
ok((cRead ?? []).length === 0, "非メンバーはプランを読めない(RLS)");

console.log("\n🎉 ステップ17(移動手段プラン) 検証: 全項目パス");
