// Regression: joining a group with the same invite code more than once must
// NOT make the member appear twice. The (group_id, user_id) primary key plus
// `on conflict do nothing` in join_group_by_code guarantee idempotency.

import { createClient } from "@supabase/supabase-js";

const url = "http://127.0.0.1:54321";
const anon =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
const mk = () => createClient(url, anon);

function assert(cond, msg) {
  if (!cond) {
    console.error("❌ FAIL:", msg);
    process.exit(1);
  }
  console.log("✓", msg);
}

async function signUp(c, tag) {
  const { data } = await c.auth.signUp({
    email: `mem_${tag}_${Date.now()}@example.com`,
    password: "password123",
    options: { data: { display_name: tag } },
  });
  return data.user.id;
}

const A = mk();
const B = mk();
const aId = await signUp(A, "owner");
const bId = await signUp(B, "joiner");

const { data: group } = await A.from("trip_groups")
  .insert({ name: "重複テスト", owner_id: aId })
  .select("id, invite_code")
  .single();

// B joins with the same code three times.
await B.rpc("join_group_by_code", { code: group.invite_code });
await B.rpc("join_group_by_code", { code: group.invite_code });
await B.rpc("join_group_by_code", { code: group.invite_code });

// Owner also pastes their own code.
await A.rpc("join_group_by_code", { code: group.invite_code });

const { data: members } = await A.from("group_members")
  .select("user_id, role")
  .eq("group_id", group.id);

const distinct = new Set(members.map((m) => m.user_id));
assert(members.length === distinct.size, "メンバー行に重複が無い");
assert(members.length === 2, `メンバーは2人（owner + joiner）(got ${members.length})`);
assert(
  members.filter((m) => m.user_id === bId).length === 1,
  "三重参加しても joiner は1人のまま",
);
assert(
  members.find((m) => m.user_id === aId)?.role === "owner",
  "オーナーは自己参加しても role=owner のまま（memberに降格しない）",
);

console.log("\n🎉 ステップ10(メンバー重複防止) 検証: 全項目パス");
