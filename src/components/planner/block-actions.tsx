"use client";

import { blockActions, type Block } from "@/logic/blocks";
import { useAsk } from "./ask";

/** What can be done to a block (logic/blocks.ts), and the panel that asks for the minutes of a partly done one. */
export function useBlockActions(p: Omit<Parameters<typeof blockActions>[0], "ask">) {
  const { ask, dialog } = useAsk();
  return { actionsFor: (workId: string, b: Block) => blockActions({ ...p, ask }, workId, b), dialog };
}
