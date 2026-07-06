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
  const email = `frd_${asciiTag}_${Date.now()}@example.com`;
  const { data, error } = await c.auth.signUp({
    email,
    password: "password123",
    options: { data: { display_name: jaName } },
  });
  assert(!error, `signUp ${jaName} (${error?.message ?? "ok"})`);
  return data.user.id;
}

// Three independent authenticated clients.
const A = client(),
  B = client(),
  C = client();
const aId = await signUp(A, "a", "フレンドA");
const bId = await signUp(B, "b", "フレンドB");
const cId = await signUp(C, "c", "他人C");

// A adds B as a friend → mutual rows exist.
const { error: addErr } = await A.rpc("add_friend", { friend: bId });
assert(!addErr, `A add_friend(B) (${addErr?.message ?? "ok"})`);

const { data: aFriends } = await A.from("friendships")
  .select("friend_id")
  .eq("user_id", aId);
assert(
  aFriends?.some((r) => r.friend_id === bId),
  "A→B friendship row exists",
);

const { data: bFriends } = await B.from("friendships")
  .select("friend_id")
  .eq("user_id", bId);
assert(
  bFriends?.some((r) => r.friend_id === aId),
  "B→A friendship row exists (mutual)",
);

// Cannot befriend self.
await A.rpc("add_friend", { friend: aId });
const { data: aSelf } = await A.from("friendships")
  .select("friend_id")
  .eq("user_id", aId)
  .eq("friend_id", aId);
assert((aSelf?.length ?? 0) === 0, "self-friend is rejected");

// A creates a group.
const { data: group, error: gErr } = await A.from("trip_groups")
  .insert({ name: "フレンド旅行", owner_id: aId })
  .select("id")
  .single();
assert(!gErr, `A creates group (${gErr?.message ?? "ok"})`);

// A invites friend B → B becomes a member.
const { error: invErr } = await A.rpc("add_member_by_friend", {
  gid: group.id,
  friend: bId,
});
assert(!invErr, `A add_member_by_friend(B) (${invErr?.message ?? "ok"})`);

const { data: members } = await A.from("group_members")
  .select("user_id")
  .eq("group_id", group.id);
assert(
  members?.some((m) => m.user_id === bId),
  "friend B added as group member",
);

// A invites non-friend C → NOT added.
await A.rpc("add_member_by_friend", { gid: group.id, friend: cId });
const { data: members2 } = await A.from("group_members")
  .select("user_id")
  .eq("group_id", group.id);
assert(
  !members2?.some((m) => m.user_id === cId),
  "non-friend C is NOT added (function check)",
);

// Non-member D cannot use add_member_by_friend even toward a friend.
const D = client();
const dId = await signUp(D, "d", "非メンバD");
await D.rpc("add_friend", { friend: bId }); // D befriends B
await D.rpc("add_member_by_friend", { gid: group.id, friend: bId });
const { data: dView } = await A.from("group_members")
  .select("user_id")
  .eq("group_id", group.id);
assert(
  (dView?.length ?? 0) === members?.length,
  "non-member D cannot add anyone to the group",
);

console.log("\n🎉 ステップ16(フレンド制度) バックエンド検証: 全項目パス");
