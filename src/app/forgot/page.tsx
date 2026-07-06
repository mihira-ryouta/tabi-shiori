import Link from "next/link";
import { requestReset } from "./actions";

export default async function ForgotPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; sent?: string }>;
}) {
  const { error, sent } = await searchParams;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center bg-white px-6">
      <div className="mb-6 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[#06C755] text-3xl shadow-sm">
          🔑
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-800">
          パスワードの再設定
        </h1>
        <p className="mt-1.5 text-sm text-slate-500">
          登録メールアドレスに再設定リンクを送ります。
        </p>
      </div>

      {sent ? (
        <div className="rounded-xl bg-[#06C755]/10 px-4 py-4 text-sm text-slate-700 ring-1 ring-[#06C755]/20">
          📩 再設定メールを送信しました。メール内のリンクから新しいパスワードを設定してください。
          <p className="mt-1 text-xs text-slate-400">
            （届かない場合は迷惑メールもご確認ください）
          </p>
        </div>
      ) : (
        <>
          {error ? (
            <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600 ring-1 ring-rose-100">
              {error}
            </p>
          ) : null}
          <form action={requestReset} className="space-y-3">
            <input
              name="email"
              type="email"
              required
              placeholder="メールアドレス"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-base outline-none focus:border-[#06C755] focus:bg-white"
            />
            <button className="w-full rounded-xl bg-[#06C755] px-4 py-3 text-base font-bold text-white active:scale-[0.98]">
              再設定メールを送る
            </button>
          </form>
        </>
      )}

      <Link
        href="/login"
        className="mt-6 text-center text-sm text-slate-400 hover:text-slate-600"
      >
        ← ログインに戻る
      </Link>
    </main>
  );
}
