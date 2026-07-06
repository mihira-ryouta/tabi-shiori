import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { updatePassword } from "./actions";

export default async function ResetPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(
      "/forgot?error=" +
        encodeURIComponent("リンクの有効期限が切れています。もう一度お試しください。"),
    );
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center bg-white px-6">
      <div className="mb-6 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[#06C755] text-3xl shadow-sm">
          🔒
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-800">
          新しいパスワード
        </h1>
        <p className="mt-1.5 text-sm text-slate-500">
          新しいパスワードを入力してください。
        </p>
      </div>

      {error ? (
        <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600 ring-1 ring-rose-100">
          {error}
        </p>
      ) : null}

      <form action={updatePassword} className="space-y-3">
        <input
          name="password"
          type="password"
          required
          minLength={6}
          placeholder="新しいパスワード（6文字以上）"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base outline-none focus:border-[#06C755] focus:bg-white"
        />
        <button className="w-full rounded-xl bg-[#06C755] px-4 py-3 text-base font-bold text-white active:scale-[0.98]">
          パスワードを更新する
        </button>
      </form>
    </main>
  );
}
