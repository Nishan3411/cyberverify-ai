"use client";

import type { ReactNode } from "react";
import { choose } from "./pick";

export const Choose = ({ claim, children }: { claim: string; children?: ReactNode }) => <button type="button" className="row-link words" onClick={() => choose(claim)}>{children ?? claim}</button>;
