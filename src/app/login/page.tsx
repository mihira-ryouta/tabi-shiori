import Link from "next/link";
import { login, signup, signInWithGoogle } from "./actions";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; email?: string }>;
}) {
  const { error, email } = await searchParams;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center bg-white px-6">
      <div className="mb-8 flex flex-col items-center">
        <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-[#06C755] text-4xl shadow-sm">
          🧳
        </div>
        <h1 className="mt-4 text-2xl font-bold text-slate-800">旅のしおり</h1>
        <p className="mt-1 text-sm text-slate-500">みんなの会話から、旅の計画を。</p>
      </div>

      {error ? (
        <p className="mb-4 w-full rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600 ring-1 ring-rose-100">
          {error}
        </p>
      ) : null}

      <form className="w-full space-y-3">
        <input
          name="email"
          type="email"
          required
          defaultValue={email ?? ""}
          placeholder="メールアドレス"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-[#06C755] focus:bg-white"
        />
        <input
          name="password"
          type="password"
          required
          minLength={6}
          placeholder="パスワード（6文字以上）"
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-[#06C755] focus:bg-white"
        />

        <button
          formAction={login}
          className="w-full rounded-xl bg-[#06C755] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#05b34c]"
        >
          ログイン
        </button>
        <button
          formAction={signup}
          className="w-full rounded-xl bg-white px-4 py-3 text-sm font-bold text-[#06C755] ring-1 ring-[#06C755] transition hover:bg-[#f0fbf4]"
        >
          新規登録
        </button>
      </form>

      <Link
        href="/forgot"
        className="mt-3 text-sm text-slate-400 hover:text-slate-600"
      >
        パスワードをお忘れですか？
      </Link>

      <div className="my-5 flex w-full items-center gap-3 text-xs text-slate-400">
        <span className="h-px flex-1 bg-slate-200" />
        または
        <span className="h-px flex-1 bg-slate-200" />
      </div>

      <form className="w-full">
        <button
          formAction={signInWithGoogle}
          className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 shadow-sm transition hover:bg-slate-50"
        >
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
            <path
              fill="#4285F4"
              d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.71-1.57 2.68-3.89 2.68-6.62z"
            />
            <path
              fill="#34A853"
              d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.81.54-1.85.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"
            />
            <path
              fill="#FBBC05"
              d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z"
            />
            <path
              fill="#EA4335"
              d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.9 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"
            />
          </svg>
          Googleでログイン
        </button>
      </form>
    </main>
  );
}
