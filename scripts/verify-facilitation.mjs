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
    email: `fac_${tag}_${Date.now()}@example.com`,
    password: "password123",
    options: { data: { display_name: name } },
  });
  return data.user.id;
}

const A = client(),
  B = client(),
  D = client();
const aId = await signUp(A, "a", "太郎");
await signUp(B, "b", "花子");
await signUp(D, "d", "部外者");

const { data: group } = await A.from("trip_groups")
  .insert({ name: "確定検証旅", owner_id: aId })
  .select("id, invite_code")
  .single();
await B.rpc("join_group_by_code", { code: group.invite_code });

const { data: item } = await A.from("decision_items")
  .insert({ group_id: group.id, type: "place", title: "行き先" })
  .select("id")
  .single();
const { data: opt } = await A.from("item_options")
  .insert({ item_id: item.id, label: "京都" })
  .select("id")
  .single();

// Member confirms (quorum/delegation) → status decided + chosen
const { error: dErr } = await A.from("decision_items")
  .update({ status: "decided", chosen_option_id: opt.id })
  .eq("id", item.id);
assert(!dErr, `member confirms item (${dErr?.message ?? "ok"})`);
let { data: row } = await A.from("decision_items")
  .select("status, chosen_option_id")
  .eq("id", item.id)
  .single();
assert(row.status === "decided", "status is decided");
assert(row.chosen_option_id === opt.id, "chosen option is recorded");

// Non-member D cannot change it (RLS)
await D.from("decision_items")
  .update({ status: "proposed" })
  .eq("id", item.id);
({ data: row } = await A.from("decision_items")
  .select("status")
  .eq("id", item.id)
  .single());
assert(row.status === "decided", "non-member cannot re-open (RLS)");

// Re-open by a member
await A.from("decision_items")
  .update({ status: "proposed", chosen_option_id: null })
  .eq("id", item.id);
({ data: row } = await A.from("decision_items")
  .select("status, chosen_option_id")
  .eq("id", item.id)
  .single());
assert(row.status === "proposed" && row.chosen_option_id === null, "member re-opens item");

// Set a deadline
const deadline = "2026-08-01T12:00:00.000Z";
await A.from("decision_items").update({ deadline }).eq("id", item.id);
({ data: row } = await A.from("decision_items")
  .select("deadline")
  .eq("id", item.id)
  .single());
assert(!!row.deadline, "deadline is set");

console.log("\n🎉 ステップ7(ファシリテーション: 確定/締切 DB) 検証: 全項目パス");
