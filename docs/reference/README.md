# Reference board

Screenshots the user picked on 13 Dec 2026 for shed's look. All three are handmade-style desktop tools: dense, flat, docked, built for the keyboard.

| File | App |
| --- | --- |
| `blick.png` | Blick (wassimulator), a video editor: Media, Monitor, Inspector / Effects / Render and Timeline panels |
| `file-pilot.png` | File Pilot (Voidstar), a file manager: two panes of tabs, a context menu with a filter |
| `raddbg.png` | The RAD Debugger (Epic Games): source, Watch, and Breakpoints panels with tabs |
| `raddbg-palette.png` | The same, with its command palette open |

## What they share, and where shed stands after the restyle (4a1c38a)

1. **The window is panels with tabs.** Each panel has its own tab strip: name, × to close, + to add. raddbg and Blick show the panel's name as a tab even when it has only one view. *Shed:* the same since `panels`. Only the + is missing (shed opens views from the palette and the layout menu).
2. **The focused panel has a 1px coloured outline.** raddbg uses blue; Blick uses a red-orange outline round the whole Timeline. Other panels keep a dim line. *Shed:* the same (sky at 50%).
3. **Near-black, almost neutral greys.** Panels and background are one or two steps apart, around #1b1d22 to #23262b. Lines are barely lighter than the panel. raddbg is warm-neutral; File Pilot is neutral with a faint blue. *Shed:* blue-grey, oklch 0.17 with chroma 0.008. Close; ours is a touch bluer.
4. **One accent, used for meaning.**
   - raddbg: blue for focus and selection. Orange-red for the current line and for the status bar when it stops ("main_thread hit a breakpoint" turns the bar red). Green toggles.
   - Blick: red-orange for the playhead and for values you can edit (Resolution 2568 × 1440).
   - File Pilot: teal fill for selected rows.
   - *Shed:* sky for focus and selection, orange for now. **Gap:** the status bar never changes colour. It could, for "behind" or an overcommitted plan.
5. **Selected rows get a solid fill across the whole row.** File Pilot uses teal; raddbg's watch rows use a dim blue. No outline, and no rounded pill. *Shed:* the same in Today and the lists.
6. **Shortcuts appear as keycaps.**
   - Small bordered boxes: raddbg's "F9" and "Ctrl + Alt + I" on Breakpoints rows, File Pilot's "Ctrl+X" and "Y" in its menu, and the palette footer's "Up / Down to navigate, Return to use, Escape to cancel".
   - Blick's status bar lists what the keys do in the panel under the mouse ("ctrl Zoom X, shift Zoom Y, alt Pan X…").
   - *Shed:* the keys dialog and tooltips have kbd chips. **Gaps:**
     - The palette has no key footer.
     - The status bar doesn't list the keys of the focused view.
     - Menu items (the File menu) don't show their shortcuts.
7. **The palette:** a centred box with a 1px accent border and a filter field on top. Rows have an icon, a name and a + to open the view in a new panel, and the key footer sits below. *Shed:* same shape, but no + per row and no footer.
8. **Fonts:** raddbg and File Pilot use a proportional sans for the window's chrome (tabs, menus, labels) and monospace only for code and values. Blick is sans throughout. *Shed:* monospace everywhere (JetBrains Mono), decided earlier. **Worth asking:** sans for the chrome and mono for times and numbers would be closer to all three.
9. **Sizes:**
   - Rows are about 20–24px at 1×, with tab strips the same height. raddbg's are taller (≈24px logical), with roomy code lines.
   - Corners: square in raddbg and Blick. File Pilot rounds its menu and palette by about 4px.
   - No shadows, except File Pilot's context menu.
   - *Shed:* 28px controls, 2px corners, no shadows.
10. **Icons sit next to text, not instead of it:** tab icons in raddbg, file-type icons in File Pilot. Blick's bottom-left tools are bare icons. *Shed:* mostly text and keys.

## Follow-ups

Built 13 Dec 2026 (key-hints.tsx):
- The palette's key footer: keycaps, then what they do, in list and tree mode.
- The focused view's keys in the status bar, as Blick's: per view (Today's block keys, Tasks' outline keys, a grid's cursor keys, Graph's), then F6, Alt+] and Ctrl+K. Wide screens only; they clip rather than wrap.
- Shortcuts in the File menu. Import and Export got keys for it: Ctrl+O and Ctrl+Shift+S ("save as": the plan saves itself). The others show a key once you give them one.
- The status bar turns red while the plan is overcommitted or the solve failed, as raddbg's does on a breakpoint.
- Palette command rows show your keys (the keymap's), not the built-in list, as keycaps.

Already there: the + on tab strips (it opens a view in that panel).

Not built:
- A + per palette view row (open in a new panel): the tab strip's + and "Split the panel right" cover it.
- Sans for the chrome and mono for data: a change to the 5 Dec decision, so ask first.
