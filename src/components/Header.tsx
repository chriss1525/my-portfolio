import Link from "next/link";

/** Top bar. */
export default function Header() {
  return (
    <header className="mx-auto flex max-w-[1360px] items-center justify-between px-4 py-4 md:px-7">
      <Link href="/" className="font-mono font-semibold text-blue">
        ~/chriss
      </Link>
      <Link href="/leaderboard" className="font-mono text-[13px] font-semibold text-dim underline-offset-4 hover:text-fg hover:underline">
        leaderboard
      </Link>
    </header>
  );
}
