import Link from "next/link";

export default function NotFound() {
  return <div className="empty"><h1>There is no page here.</h1><p>The address may be mistyped. <Link href="/">Check a claim</Link> or open the <Link href="/library/">library</Link>.</p></div>;
}
