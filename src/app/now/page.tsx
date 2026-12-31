import type { Metadata } from "next";
import { NowWindow } from "@/components/planner/now-window";

export const metadata: Metadata = { title: "On now — shed" };

export default function Page() {
  return (
    <>
      {/* the window is see-through: only what NowWindow paints shows */}
      <style>{"html,body{background:transparent!important;overflow:hidden;overscroll-behavior:none;touch-action:none}"}</style>
      <NowWindow />
    </>
  );
}
