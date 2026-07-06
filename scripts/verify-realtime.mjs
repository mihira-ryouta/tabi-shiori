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
    email: `rt_${tag}_${Date.now()}@example.com`,
    password: "password123",
    options: { data: { display_name: name } },
  });
  return data.user.id;
}

const A = client(),
  B = client();
const aId = await signUp(A, "a", "太郎");
await signUp(B, "b", "花子");

const { data: group } = await A.from("trip_groups")
  .insert({ name: "Realtime検証旅", owner_id: aId })
  .select("id, invite_code")
  .single();
await B.rpc("join_group_by_code", { code: group.invite_code });
const bId = (await B.auth.getUser()).data.user.id;

// Realtime + RLS: the socket must carry the user's access token, otherwise it
// connects as anon and RLS denies every row (silent — no events).
const aToken = (await A.auth.getSession()).data.session.access_token;
await A.realtime.setAuth(aToken);

// One attempt: subscribe, post from B, wait for A to receive it.
function attempt(n) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      A.removeChannel(channel);
      reject(new Error(`timeout on attempt ${n}`));
    }, 8000);
    const channel = A.channel(`messages:${group.id}:${n}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `group_id=eq.${group.id}`,
        },
        (payload) => {
          clearTimeout(timer);
          resolve(payload.new);
        },
      )
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await B.from("messages").insert({
            group_id: group.id,
            user_id: bId,
            content: "リアルタイム届く？",
          });
        }
      });
  });
}

// Retry to tolerate the realtime container warming up (e.g. right after db reset).
let msg = null;
for (let n = 1; n <= 3 && !msg; n++) {
  try {
    msg = await attempt(n);
  } catch (e) {
    console.log(`  (${e.message}, retrying…)`);
  }
}

assert(!!msg, "A received B's message over realtime");
assert(msg.content === "リアルタイム届く？", "realtime payload content matches");
console.log("\n🎉 ステップ3(Realtime配信) E2E検証: パス");
process.exit(0);
