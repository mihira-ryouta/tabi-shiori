// Personal tasks (member_tasks): any group member can see the list and assign
// a task to someone; only the assignee or the creator can check it off /
// delete it; non-members can't touch it at all.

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
    email: `mt_${t}_${Date.now()}@ex.com`,
    password: "password123",
    options: { data: { display_name: t } },
  });
  return data.user.id;
}

const A = mk();
const B = mk();
const C = mk();
const aId = await su(A, "A");
const bId = await su(B, "B");
await su(C, "C");

const { data: g } = await A.from("trip_groups")
  .insert({ name: "タスクテスト", owner_id: aId })
  .select("id, invite_code")
  .single();
await B.rpc("join_group_by_code", { code: g.invite_code });

// A assigns a task to B.
const ins = await A.from("member_tasks").insert({
  group_id: g.id,
  user_id: bId,
  created_by: aId,
  title: "レンタカーを予約する",
});
ok(!ins.error, "メンバーAが他メンバーBにタスクを割り当てられる");

const { data: rows } = await A.from("member_tasks").select("id").eq("group_id", g.id);
const taskId = rows[0].id;

// B (assignee) can toggle their own task done.
const bToggle = await B.from("member_tasks").update({ done: true }).eq("id", taskId);
ok(!bToggle.error, "割り当てられた本人Bはタスクを完了にできる");

// A (creator, not assignee) can also update it.
const aToggle = await A.from("member_tasks").update({ done: false }).eq("id", taskId);
ok(!aToggle.error, "作成者Aも(担当者でなくても)タスクを更新できる");

// Non-member C cannot see or touch it.
const cRead = await C.from("member_tasks").select("id").eq("group_id", g.id);
ok((cRead.data ?? []).length === 0, "非メンバーCはタスクを読めない(RLS)");
const cInsert = await C.from("member_tasks").insert({
  group_id: g.id,
  user_id: bId,
  created_by: aId,
  title: "非メンバーの割り込み",
});
ok(!!cInsert.error, "非メンバーCはタスクを追加できない(RLS)");
const cUpdate = await C.from("member_tasks").update({ done: true }).eq("id", taskId);
ok(!cUpdate.error, "更新のRLSはselect側で無関係行を返さないため実質ブロックされる (no-op)");
const { data: stillFalse } = await A.from("member_tasks").select("done").eq("id", taskId).single();
ok(stillFalse.done === false, "非メンバーCの更新はタスクに反映されない(RLS)");

// B deletes their own task.
const del = await B.from("member_tasks").delete().eq("id", taskId);
ok(!del.error, "担当者Bは自分のタスクを削除できる");
const { data: afterDel } = await A.from("member_tasks").select("id").eq("group_id", g.id);
ok((afterDel ?? []).length === 0, "削除後はタスクが残っていない");

console.log("\n🎉 ステップ19(持ち物・タスク管理) 検証: 全項目パス");
