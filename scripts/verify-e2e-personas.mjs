// End-to-end persona scenario: proves the core design promise —
// even with a ghost (non-responder), the group converges on ONE plan via
// quorum, and the silent member is reflected (not ignored, not blocking).
//
// Uses the REAL tally/itinerary logic (compiled from src/lib) against data
// round-tripped through the database.

import { execSync } from "node:child_process";
import { rmSync, writeFileSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

// --- compile the real lib ---
rmSync("/tmp/tabi-lib", { recursive: true, force: true });
execSync(
  "npx tsc src/lib/tally.ts src/lib/itinerary.ts --outDir /tmp/tabi-lib --module es2022 --target es2022 --moduleResolution bundler --skipLibCheck",
  { stdio: "ignore" },
);
const itinPath = "/tmp/tabi-lib/itinerary.js";
writeFileSync(
  itinPath,
  readFileSync(itinPath, "utf8").replace('from "./tally"', 'from "./tally.js"'),
);
const { tallyItem } = await import("/tmp/tabi-lib/tally.js");
const { buildItinerary } = await import("/tmp/tabi-lib/itinerary.js");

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
    email: `e2e_${tag}_${Date.now()}@example.com`,
    password: "password123",
    options: { data: { display_name: name } },
  });
  return data.user.id;
}
const uid = async (c) => (await c.auth.getUser()).data.user.id;

// Personas
const A = client(); // 幹事（推進役）
const B = client(); // サイレント同調者
const C = client(); // ゴースト（無回答）
const D = client(); // 後乗り参加
const aId = await signUp(A, "a", "幹事A");
await signUp(B, "b", "サイレントB");
await signUp(C, "c", "ゴーストC");
await signUp(D, "d", "後乗りD");

// 1) group + members
const { data: group } = await A.from("trip_groups")
  .insert({ name: "ゼミ旅行", owner_id: aId })
  .select("id, invite_code")
  .single();
await B.rpc("join_group_by_code", { code: group.invite_code });
await C.rpc("join_group_by_code", { code: group.invite_code });
console.log("✓ 幹事Aがグループ作成、B・Cが参加（この時点で3人）");

// 2) free chat
await A.from("messages").insert({
  group_id: group.id,
  user_id: aId,
  content: "京都か大阪で迷ってる。京都行きたい！",
});
console.log("✓ 会話が発生");

// 3) extraction result (行き先: 京都 / 大阪) — represents "会話から整理"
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
console.log("✓ 決定項目「行き先」と候補（京都/大阪）を抽出");

// 4) votes — A active, B weak; C stays SILENT (ghost)
await A.from("item_responses").upsert(
  { item_id: item.id, user_id: aId, option_id: kyoto, stance: "yes" },
  { onConflict: "item_id,user_id" },
);
await B.from("item_responses").upsert(
  { item_id: item.id, user_id: await uid(B), option_id: kyoto, stance: "ok" },
  { onConflict: "item_id,user_id" },
);
console.log("✓ A=積極賛成(京都), B=消極的容認(京都), C=無回答（ゴースト）");

// 5) latecomer D joins AFTER discussion started, then votes
await D.rpc("join_group_by_code", { code: group.invite_code });
await D.from("item_responses").upsert(
  { item_id: item.id, user_id: await uid(D), option_id: kyoto, stance: "yes" },
  { onConflict: "item_id,user_id" },
);
console.log("✓ 後乗りDが途中参加して投票（メンバーは4人に）");

// --- read back the state and run the REAL logic ---
async function loadItinerary(clientForRead) {
  const { data: members } = await clientForRead
    .from("group_members")
    .select("user_id")
    .eq("group_id", group.id);
  const { data: its } = await clientForRead
    .from("decision_items")
    .select("id, type, title, status, chosen_option_id")
    .eq("group_id", group.id);
  const { data: options } = await clientForRead
    .from("item_options")
    .select("id, item_id, label")
    .in("item_id", its.map((i) => i.id));
  const { data: responses } = await clientForRead
    .from("item_responses")
    .select("item_id, user_id, option_id, stance")
    .in("item_id", its.map((i) => i.id));
  const labelById = new Map(options.map((o) => [o.id, o.label]));
  const withTally = its.map((it) => {
    const o = options.filter((x) => x.item_id === it.id);
    const r = responses.filter((x) => x.item_id === it.id);
    return {
      id: it.id,
      type: it.type,
      title: it.title,
      optionCount: o.length,
      status: it.status,
      chosenLabel: it.chosen_option_id ? labelById.get(it.chosen_option_id) : null,
      tally: tallyItem(members.length, o, r),
    };
  });
  return { members: members.length, itinerary: buildItinerary(withTally), withTally };
}

const before = await loadItinerary(A);
const placeTally = before.withTally[0].tally;

assert(before.members === 4, `members = 4 (got ${before.members})`);
assert(placeTally.respondentCount === 3, "回答者は3人（A/B/D）");
assert(placeTally.silentCount === 1, "無回答は1人（ゴーストC）として計上");
assert(placeTally.leader?.label === "京都", "第一候補は京都");
assert(
  placeTally.quorumMet === true,
  "ゴーストがいてもクォーラムで前進できる（全員待ちで止まらない）",
);
assert(
  before.itinerary.nextAction?.kind === "confirm",
  "次の一手は『確定する』（人間に渡すのは1つだけ）",
);
assert(before.itinerary.decidedCount === 0, "この時点では未確定");

// 6) confirm via quorum
await A.from("decision_items")
  .update({ status: "decided", chosen_option_id: kyoto })
  .eq("id", item.id);

const after = await loadItinerary(A);
assert(after.itinerary.decidedCount === 1, "確定後は decidedCount = 1");
assert(after.itinerary.lines.length === 1, "しおりの第一案は必ず1本");
assert(after.itinerary.lines[0].chosen === "京都", "第一案の行き先＝京都で確定");
assert(after.itinerary.lines[0].decided === true, "行を確定済みとして描画");
assert(
  after.itinerary.overallConfidence === "high",
  "確定済み項目は確度=高",
);
assert(
  after.itinerary.nextAction === null,
  "全項目が片付けば次の一手はなし（完了）",
);

console.log("\n🎉 ステップ8(ペルソナ通し検証) 全項目パス：");
console.log(
  "   ゴースト/サイレント/後乗りが混在しても、クォーラムで前進し単一のしおりに収束。",
);
