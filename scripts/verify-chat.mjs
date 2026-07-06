import { createClient } from "@supabase/supabase-js";

const url = "http://127.0.0.1:54321";
const anon =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";

const client = () => createClient(url, anon);
function assert(cond, msg) {
  if (!cond) {
    console.error("❌ FAIL:", msg);
    process.exit(1);
  }
  console.log("✓", msg);
}
async function signUp(c, tag, name) {
  const { data, error } = await c.auth.signUp({
    email: `chat_${tag}_${Date.now()}@example.com`,
    password: "password123",
    options: { data: { display_name: name } },
  });
  assert(!error, `signUp ${name} (${error?.message ?? "ok"})`);
  return data.user.id;
}

const A = client(),
  B = client(),
  C = client();
const aId = await signUp(A, "a", "太郎");
await signUp(B, "b", "花子");
await signUp(C, "c", "部外者");

const { data: group } = await A.from("trip_groups")
  .insert({ name: "チャット検証旅", owner_id: aId })
  .select("id, invite_code")
  .single();
await B.rpc("join_group_by_code", { code: group.invite_code });

// B (member) posts a message
const { error: postErr } = await B.from("messages").insert({
  group_id: group.id,
  user_id: (await B.auth.getUser()).data.user.id,
  content: "みんな、京都どう？",
});
assert(!postErr, `member B can post (${postErr?.message ?? "ok"})`);

// A (member) can read it
const { data: msgs } = await A.from("messages")
  .select("content")
  .eq("group_id", group.id);
assert(msgs?.length === 1, `member A reads the message (got ${msgs?.length})`);
assert(msgs?.[0].content === "みんな、京都どう？", "message content matches");

// C (non-member) cannot read
const { data: cRead } = await C.from("messages")
  .select("id")
  .eq("group_id", group.id);
assert((cRead?.length ?? 0) === 0, "non-member C cannot read messages (RLS)");

// C cannot post to a group they are not in
const { error: cPost } = await C.from("messages").insert({
  group_id: group.id,
  user_id: (await C.auth.getUser()).data.user.id,
  content: "勝手に投稿",
});
assert(!!cPost, "non-member C cannot post (RLS)");

console.log("\n🎉 ステップ3(自由チャット) バックエンド検証: 全項目パス");
