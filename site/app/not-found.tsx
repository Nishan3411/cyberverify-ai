import Link from "next/link";
export default function NotFound() {
  return <article className="page"><header><h1>No document has this address.</h1><p className="lede"><Link href="/">Go to the start</Link></p></header></article>;
}
