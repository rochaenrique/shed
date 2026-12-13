import { act, fireEvent, screen } from "@testing-library/react";

/** In a test: opens the time or date field named `label` (pickers.tsx), types `text` and presses Enter, as a person would. */
export function pickIn(label: string, text: string) {
  act(() => void fireEvent.click(screen.getByLabelText(label)));
  const box = screen.queryByLabelText("Type a time") ?? screen.getByLabelText("Type a day");
  act(() => void fireEvent.change(box, { target: { value: text } }));
  act(() => void fireEvent.keyDown(box, { key: "Enter" }));
}
