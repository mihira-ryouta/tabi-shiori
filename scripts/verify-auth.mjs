import { createClient } from "@supabase/supabase-js";

const url = "http://127.0.0.1:54321";
const anon =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";

const supabase = createClient(url, anon);
const email = `verify_${Date.now()}@example.com`;
const password = "password123";

function assert(cond, msg) {
  if (!cond) {
    console.error("❌ FAIL:", msg);
    process.exit(1);
  }
  console.log("✓", msg);
}

// 1. Sign up
const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
  email,
  password,
  options: { data: { display_name: "テスト太郎" } },
});
assert(!signUpErr, `signUp succeeds (${signUpErr?.message ?? "ok"})`);
const userId = signUpData.user?.id;
assert(!!userId, "new user has an id");
assert(!!signUpData.session, "session issued immediately (email confirm off)");

// 2. Profile auto-created by trigger
const { data: profile, error: profErr } = await supabase
  .from("profiles")
  .select("*")
  .eq("id", userId)
  .single();
assert(!profErr, `profile row readable (${profErr?.message ?? "ok"})`);
assert(
  profile?.display_name === "テスト太郎",
  `trigger populated display_name from metadata (got: "${profile?.display_name}")`,
);

// 3. Update own profile under RLS
const { error: updErr } = await supabase
  .from("profiles")
  .update({ age_band: "20代", considerations: "車酔いしやすい" })
  .eq("id", userId);
assert(!updErr, `update own profile allowed by RLS (${updErr?.message ?? "ok"})`);

// 4. Read back
const { data: after } = await supabase
  .from("profiles")
  .select("age_band, considerations, updated_at, created_at")
  .eq("id", userId)
  .single();
assert(after?.age_band === "20代", "age_band persisted");
assert(after?.considerations === "車酔いしやすい", "considerations persisted");
assert(
  after?.updated_at !== after?.created_at,
  "updated_at trigger advanced updated_at",
);

console.log("\n🎉 ステップ1(ユーザー作成) バックエンド検証: 全項目パス");
