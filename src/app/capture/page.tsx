import type { Metadata } from "next";
import { CaptureWindow } from "@/components/planner/capture-window";

export const metadata: Metadata = { title: "Add a task — shed" };

export default function Page() {
  return <CaptureWindow />;
}
