/** The hero, the examples and the list of mistakes all open a claim in the same place. */
export const CHOOSE = "cv:choose";
export const choose = (text: string) => {
  dispatchEvent(new CustomEvent(CHOOSE, { detail: text }));
  document.getElementById("check")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
};
