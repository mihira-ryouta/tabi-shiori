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
  const { data } = await c.auth.signUp({
    email: `resp_${tag}_${Date.now()}@example.com`,
    password: "password123",
    options: { data: { display_name: name } },
  });
  return data.user.id;
}
const uid = async (c) => (await c.auth.getUser()).data.user.id;

const A = client(),
  B = client(),
  C = client(),
  D = client();
const aId = await signUp(A, "a", "太郎");
await signUp(B, "b", "花子");
await signUp(C, "c", "次郎");
await signUp(D, "d", "部外者");

const { data: group } = await A.from("trip_groups")
  .insert({ name: "投票検証旅", owner_id: aId })
  .select("id, invite_code")
  .single();
await B.rpc("join_group_by_code", { code: group.invite_code });
await C.rpc("join_group_by_code", { code: group.invite_code });

const { data: item } = await A.from("decision_items")
  .insert({ group_id: group.id, type: "place", title: "行き先" })
  .select("id")
  .single();
const { data: opts } = await A.from("item_options")
  .insert([
    { item_id: item.id, label: "京都" },
    { item_id: item.id, label: "大阪" },
  ])
  .select("id, label");
const kyoto = opts.find((o) => o.label === "京都").id;
const osaka = opts.find((o) => o.label === "大阪").id;

// Cast votes (4 states; D stays silent = no row)
const { error: e1 } = await A.from("item_responses").upsert(
  { item_id: item.id, user_id: aId, option_id: kyoto, stance: "yes" },
  { onConflict: "item_id,user_id" },
);
assert(!e1, `member A votes (${e1?.message ?? "ok"})`);
await B.from("item_responses").upsert(
  { item_id: item.id, user_id: await uid(B), option_id: kyoto, stance: "ok" },
  { onConflict: "item_id,user_id" },
);
await C.from("item_responses").upsert(
  { item_id: item.id, user_id: await uid(C), option_id: osaka, stance: "no" },
  { onConflict: "item_id,user_id" },
);

// Member A can read all responses
const { data: rows } = await A.from("item_responses")
  .select("user_id, option_id, stance")
  .eq("item_id", item.id);
assert(rows?.length === 3, `3 responses recorded (got ${rows?.length})`);

// Non-member D cannot read or vote
const { data: dRead } = await D.from("item_responses")
  .select("user_id")
  .eq("item_id", item.id);
assert((dRead?.length ?? 0) === 0, "non-member D cannot read responses (RLS)");
const { error: dVote } = await D.from("item_responses").insert({
  item_id: item.id,
  user_id: await uid(D),
  option_id: kyoto,
  stance: "yes",
});
assert(!!dVote, "non-member D cannot vote (RLS)");

// A changes their vote (upsert) — still 3 rows, A now on 大阪
await A.from("item_responses").upsert(
  { item_id: item.id, user_id: aId, option_id: osaka, stance: "no" },
  { onConflict: "item_id,user_id" },
);
const { data: rows2 } = await A.from("item_responses")
  .select("user_id, option_id")
  .eq("item_id", item.id);
assert(rows2?.length === 3, "vote update does not duplicate rows");
const aRow = rows2.find((r) => r.user_id === aId);
assert(aRow?.option_id === osaka, "A's vote was updated");

console.log("\n🎉 ステップ5(投票/4状態 DB) 検証: 全項目パス");
