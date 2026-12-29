import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page-head">
      <h1>Page not found</h1>
      <p>There is nothing at this address. <Link href="/">Check a claim</Link> instead.</p>
    </div>
  );
}
