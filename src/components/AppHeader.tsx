import Link from "next/link";

export default function AppHeader({
  title,
  back,
  right,
}: {
  title: string;
  back?: string;
  right?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-10 mx-auto flex h-14 max-w-md items-center border-b border-slate-200 bg-white px-2">
      {back ? (
        <Link
          href={back}
          aria-label="戻る"
          className="flex h-9 w-9 items-center justify-center text-2xl leading-none text-slate-500"
        >
          ‹
        </Link>
      ) : (
        <span className="h-9 w-9" />
      )}
      <h1 className="flex-1 truncate text-center text-base font-semibold text-slate-800">
        {title}
      </h1>
      <span className="flex h-9 min-w-9 items-center justify-end pr-1">
        {right}
      </span>
    </header>
  );
}
