// Chat photo attachments: a member can upload to the group's folder in the
// 'chat-images' bucket and attach it to a message; a non-member cannot upload
// into that folder; the public URL is readable.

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
    email: `ci_${t}_${Date.now()}@ex.com`,
    password: "password123",
    options: { data: { display_name: t } },
  });
  return data.user.id;
}

const A = mk();
const C = mk();
const aId = await su(A, "A");
await su(C, "C"); // non-member

const { data: g } = await A.from("trip_groups")
  .insert({ name: "写真テスト", owner_id: aId })
  .select("id")
  .single();

const bytes = new Uint8Array([1, 2, 3, 4]);
const path = `${g.id}/test.jpg`;

// Member A can upload into their group's folder.
const up = await A.storage.from("chat-images").upload(path, bytes, {
  contentType: "image/jpeg",
});
ok(!up.error, "メンバーがグループフォルダに画像をアップロードできる");

// Public URL is readable (bucket is public, like avatars).
const { data: pub } = A.storage.from("chat-images").getPublicUrl(path);
const res = await fetch(pub.publicUrl);
ok(res.ok, "アップロードした画像に公開URLでアクセスできる");

// Message row round-trips with image_url.
const ins = await A.from("messages").insert({
  group_id: g.id,
  user_id: aId,
  content: "📷 写真",
  image_url: pub.publicUrl,
});
ok(!ins.error, "image_url 付きメッセージを保存できる");

// Non-member C cannot upload into A's group folder (RLS).
const cPath = `${g.id}/intruder.jpg`;
const cUp = await C.storage.from("chat-images").upload(cPath, bytes, {
  contentType: "image/jpeg",
});
ok(!!cUp.error, "非メンバーは他グループのフォルダにアップロードできない(RLS)");

console.log("\n🎉 ステップ18(チャット写真) 検証: 全項目パス");
