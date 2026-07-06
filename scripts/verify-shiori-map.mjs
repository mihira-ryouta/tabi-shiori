// Verifies the しおり map: the shiori page pins the CHOSEN place when decided,
// the LEADING place while still deciding, and ignores non-place items and
// options without geocoded coordinates.
//
// Runs the SAME queries + derivation the shiori page uses (src/app/groups/[id]/
// shiori/page.tsx), round-tripped through the DB under RLS.

import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

// --- compile the real tally lib ---
rmSync("/tmp/tabi-lib-map", { recursive: true, force: true });
execSync(
  "npx tsc src/lib/tally.ts --outDir /tmp/tabi-lib-map --module es2022 --target es2022 --moduleResolution bundler --skipLibCheck",
  { stdio: "ignore" },
);
const { tallyItem } = await import("/tmp/tabi-lib-map/tally.js");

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
    email: `map_${tag}_${Date.now()}@example.com`,
    password: "password123",
    options: { data: { display_name: name } },
  });
  return data.user.id;
}

const A = client();
const B = client();
const aId = await signUp(A, "a", "幹事A");
const bId = await signUp(B, "b", "同行B");

const { data: group } = await A.from("trip_groups")
  .insert({ name: "地図テスト旅行", owner_id: aId })
  .select("id, invite_code")
  .single();
await B.rpc("join_group_by_code", { code: group.invite_code });

// place item #1 — 京都(coords)/大阪(coords), will be DECIDED → 京都
const { data: place1 } = await A.from("decision_items")
  .insert({ group_id: group.id, type: "place", title: "行き先" })
  .select("id")
  .single();
const { data: p1opts } = await A.from("item_options")
  .insert([
    { item_id: place1.id, label: "京都", meta: { lat: 35.0116, lng: 135.7681 } },
    { item_id: place1.id, label: "大阪", meta: { lat: 34.6937, lng: 135.5023 } },
  ])
  .select("id, label");
const kyoto = p1opts.find((o) => o.label === "京都").id;

// place item #2 — 金沢(coords), UNDECIDED but has a leader via votes
const { data: place2 } = await A.from("decision_items")
  .insert({ group_id: group.id, type: "place", title: "寄り道" })
  .select("id")
  .single();
const { data: p2opts } = await A.from("item_options")
  .insert([{ item_id: place2.id, label: "金沢", meta: { lat: 36.5613, lng: 136.6562 } }])
  .select("id, label");
const kanazawa = p2opts[0].id;
await A.from("item_responses").upsert(
  { item_id: place2.id, user_id: aId, option_id: kanazawa, stance: "yes" },
  { onConflict: "item_id,user_id" },
);
await B.from("item_responses").upsert(
  { item_id: place2.id, user_id: bId, option_id: kanazawa, stance: "yes" },
  { onConflict: "item_id,user_id" },
);

// non-place item — should NEVER appear on the map even with coords in meta
const { data: budget } = await A.from("decision_items")
  .insert({ group_id: group.id, type: "budget", title: "予算" })
  .select("id")
  .single();
await A.from("item_options")
  .insert([{ item_id: budget.id, label: "3万円", meta: { lat: 0, lng: 0 } }]);

// place option WITHOUT coords — should be skipped gracefully
const { data: place3 } = await A.from("decision_items")
  .insert({ group_id: group.id, type: "place", title: "未ジオコード" })
  .select("id")
  .single();
await A.from("item_options")
  .insert([{ item_id: place3.id, label: "どこか", meta: {} }]);

// decide place #1 → 京都
await A.from("decision_items")
  .update({ status: "decided", chosen_option_id: kyoto })
  .eq("id", place1.id);

// --- replicate the shiori page's queries + map derivation (as member B, under RLS) ---
function buildMapPoints(items, options, responses, memberCount) {
  const optsByItem = new Map();
  const labelById = new Map();
  const metaById = new Map();
  for (const o of options) {
    const arr = optsByItem.get(o.item_id) ?? [];
    arr.push({ id: o.id, label: o.label });
    optsByItem.set(o.item_id, arr);
    labelById.set(o.id, o.label);
    metaById.set(o.id, o.meta ?? {});
  }
  const rows = items.map((it) => {
    const opts = optsByItem.get(it.id) ?? [];
    const tally = tallyItem(memberCount, opts, responses.filter((r) => r.item_id === it.id));
    const decided = it.status === "decided";
    const chosenLabel = it.chosen_option_id ? labelById.get(it.chosen_option_id) ?? null : null;
    return { it, tally, decided, chosenLabel };
  });
  const mapPoints = [];
  for (const r of rows) {
    if (r.it.type !== "place") continue;
    const optId = r.decided ? r.it.chosen_option_id : r.tally.leader?.id;
    if (!optId) continue;
    const m = metaById.get(optId);
    const label = r.decided ? r.chosenLabel : r.tally.leader?.label ?? null;
    if (m && typeof m.lat === "number" && typeof m.lng === "number" && label) {
      mapPoints.push({ label, lat: m.lat, lng: m.lng });
    }
  }
  const decidedPins = rows.filter((r) => r.it.type === "place" && r.decided).length;
  return { mapPoints, decidedPins };
}

const { data: members } = await B.from("group_members")
  .select("user_id")
  .eq("group_id", group.id);
const { data: items } = await B.from("decision_items")
  .select("id, type, title, status, chosen_option_id, deadline")
  .eq("group_id", group.id)
  .order("created_at", { ascending: true });
const { data: options } = await B.from("item_options")
  .select("id, item_id, label, meta")
  .in("item_id", items.map((i) => i.id));
const { data: responses } = await B.from("item_responses")
  .select("item_id, user_id, option_id, stance")
  .in("item_id", items.map((i) => i.id));

const { mapPoints, decidedPins } = buildMapPoints(
  items,
  options,
  responses,
  members.length,
);

const labels = mapPoints.map((p) => p.label).sort();
assert(mapPoints.length === 2, `2件のスポットがピン留めされる (got ${mapPoints.length})`);
assert(labels.join(",") === "京都,金沢", `確定=京都・第一候補=金沢のみ (got ${labels.join(",")})`);
const kyotoPin = mapPoints.find((p) => p.label === "京都");
assert(
  Math.abs(kyotoPin.lat - 35.0116) < 1e-6 && Math.abs(kyotoPin.lng - 135.7681) < 1e-6,
  "確定スポットの座標が meta と一致",
);
assert(!labels.includes("3万円"), "非place項目（予算）は地図に出ない");
assert(!labels.includes("どこか"), "座標なしのplace候補はスキップされる");
assert(decidedPins === 1, `確定ピンは1件 (got ${decidedPins})`);

console.log("\n🎉 ステップ9(しおり地図) 検証: 全項目パス");
console.log("   確定/第一候補のスポットだけを地図にピン留め、非place・未ジオコードは除外。");
