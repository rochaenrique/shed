import type { Metadata } from "next";
import { PeekWindow } from "@/components/planner/peek-window";

export const metadata: Metadata = { title: "Today — shed" };

export default function Page() {
  return <PeekWindow />;
}
