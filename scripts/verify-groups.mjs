import { createClient } from "@supabase/supabase-js";

const url = "http://127.0.0.1:54321";
const anon =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";

function client() {
  return createClient(url, anon);
}
function assert(cond, msg) {
  if (!cond) {
    console.error("❌ FAIL:", msg);
    process.exit(1);
  }
  console.log("✓", msg);
}
async function signUp(c, asciiTag, jaName) {
  const email = `grp_${asciiTag}_${Date.now()}@example.com`;
  const { data, error } = await c.auth.signUp({
    email,
    password: "password123",
    options: { data: { display_name: jaName } },
  });
  assert(!error, `signUp ${jaName} (${error?.message ?? "ok"})`);
  return data.user.id;
}

// Three independent authenticated clients
const A = client(),
  B = client(),
  C = client();
const aId = await signUp(A, "a", "オーナーA");
const bId = await signUp(B, "b", "参加者B");
await signUp(C, "c", "部外者C");

// A creates a group
const { data: group, error: gErr } = await A.from("trip_groups")
  .insert({
    name: "夏の京都旅行",
    destination: "京都",
    start_date: "2026-08-10",
    end_date: "2026-08-12",
    owner_id: aId,
  })
  .select("id, invite_code")
  .single();
assert(!gErr, `A creates group (${gErr?.message ?? "ok"})`);
assert(!!group.invite_code, "group has an invite_code");

// Trigger auto-added A as owner member
const { data: ownerRow } = await A.from("group_members")
  .select("role")
  .eq("group_id", group.id)
  .eq("user_id", aId)
  .single();
assert(ownerRow?.role === "owner", "owner auto-added as member via trigger");

// B joins via invite code
const { data: joinedGid, error: joinErr } = await B.rpc("join_group_by_code", {
  code: group.invite_code,
});
assert(!joinErr, `B joins via invite code (${joinErr?.message ?? "ok"})`);
assert(joinedGid === group.id, "join returns the correct group id");

// A now sees 2 members
const { data: members } = await A.from("group_members")
  .select("user_id")
  .eq("group_id", group.id);
assert(members?.length === 2, `group has 2 members (got ${members?.length})`);

// B can read the group now
const { data: bView } = await B.from("trip_groups")
  .select("name")
  .eq("id", group.id)
  .single();
assert(bView?.name === "夏の京都旅行", "B can read group after joining");

// C (non-member) cannot see the group
const { data: cView } = await C.from("trip_groups")
  .select("id")
  .eq("id", group.id);
assert((cView?.length ?? 0) === 0, "non-member C cannot see the group (RLS)");

// C cannot join with a wrong code
const { error: badJoin } = await C.rpc("join_group_by_code", {
  code: "deadbeefdead",
});
assert(!!badJoin, "join with invalid code is rejected");

console.log("\n🎉 ステップ2(グループ作成) バックエンド検証: 全項目パス");
