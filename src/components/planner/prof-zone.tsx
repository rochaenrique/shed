"use client";

import { Profiler, type ProfilerOnRenderCallback, type ReactNode } from "react";
import { profAdd, profOn } from "@/core/prof";

// render time per part of the page, summed into the profile (prof.ts). React calls it only
// in development or a profiling build (`next build --profile`); otherwise it costs nothing.
const onRender: ProfilerOnRenderCallback = (id, _phase, actual) => {
  if (profOn()) profAdd(`render ${id}`, actual);
};

export function Zone({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Profiler id={id} onRender={onRender}>
      {children}
    </Profiler>
  );
}
