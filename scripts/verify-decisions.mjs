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
    email: `dec_${tag}_${Date.now()}@example.com`,
    password: "password123",
    options: { data: { display_name: name } },
  });
  return data.user.id;
}

const A = client(),
  B = client(),
  C = client();
const aId = await signUp(A, "a", "太郎");
await signUp(B, "b", "花子");
await signUp(C, "c", "部外者");

const { data: group } = await A.from("trip_groups")
  .insert({ name: "決定グラフ検証旅", owner_id: aId })
  .select("id, invite_code")
  .single();
await B.rpc("join_group_by_code", { code: group.invite_code });

// A creates a decision item (行き先) with candidate options.
const { data: item, error: iErr } = await A.from("decision_items")
  .insert({ group_id: group.id, type: "place", title: "行き先" })
  .select("id")
  .single();
assert(!iErr, `member creates decision_item (${iErr?.message ?? "ok"})`);

const { error: oErr } = await A.from("item_options").insert([
  { item_id: item.id, label: "京都", meta: { price: 3000, duration_min: 120 } },
  { item_id: item.id, label: "大阪", meta: { price: 2000, duration_min: 90 } },
]);
assert(!oErr, `member adds item_options (${oErr?.message ?? "ok"})`);

// B (member) can read items and options.
const { data: bItems } = await B.from("decision_items")
  .select("id, title")
  .eq("group_id", group.id);
assert(bItems?.length === 1, `member B reads items (got ${bItems?.length})`);
const { data: bOpts } = await B.from("item_options")
  .select("label")
  .eq("item_id", item.id);
assert(bOpts?.length === 2, `member B reads options (got ${bOpts?.length})`);

// Idempotent extraction: duplicate (group,type,title) is rejected.
const { error: dupErr } = await A.from("decision_items").insert({
  group_id: group.id,
  type: "place",
  title: "行き先",
});
assert(!!dupErr, "duplicate decision_item rejected (unique constraint)");

// C (non-member) cannot see items and cannot add options.
const { data: cItems } = await C.from("decision_items")
  .select("id")
  .eq("group_id", group.id);
assert((cItems?.length ?? 0) === 0, "non-member C cannot see items (RLS)");
const { error: cOptErr } = await C.from("item_options").insert({
  item_id: item.id,
  label: "勝手に追加",
});
assert(!!cOptErr, "non-member C cannot add options (RLS)");

console.log("\n🎉 ステップ4(決定グラフ DB基盤) 検証: 全項目パス");
