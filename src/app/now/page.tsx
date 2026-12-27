import type { Metadata } from "next";
import { NowWindow } from "@/components/planner/now-window";

export const metadata: Metadata = { title: "On now — shed" };

export default function Page() {
  return <NowWindow />;
}
