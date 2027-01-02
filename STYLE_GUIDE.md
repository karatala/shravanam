# Shravanam style guide

This file is the one place with the look rules of the interface. Read it before you add or change anything that a person sees. The owner made these decisions and does not want to repeat them. When the owner gives a new remark about the look, add the rule here in the same change, and add a check if a program can find the mistake.

Other files: `src/theme.css` has the values, `vendor/shared/docs/UI_GUIDE.md` tells which shared control to use, `src/AGENTS.md` describes each screen. If a text there disagrees with this file, ask the owner.

## 1. The first question: does the element have a surface?

A surface is any fill that the person sees: a button background, a colored circle, a pill group under the button, a filled check mark, a chosen segment. It does not matter which HTML element has the fill. Look at the screen, not at the name of the control.

| The person sees | Under the mouse | Never |
| --- | --- | --- |
| Button, circle or pill with a fill | The same fill gets lighter | Glow of the button, its icon or its text |
| Button in a group with a common fill | A lighter spot of the group color under this button | Rise, glow, a gray spot on a colored group |
| Accent fill: Play, a chosen segment, an on button | A lighter accent | Gray or another color |
| Filled check mark | The square gets lighter | Glow |
| Icon without a fill, also the speed text in the mini player | White glow in its own color | A surface, the accent color |
| Text tab with a bottom line | Lighter text, the chosen one too | Surface, glow |
| Time link in a text | Underline | Glow, surface |
| Row of a list, menu or settings | The row gets a light fill, a chosen row gets a lighter one | Glow, rise |
| Text field, number field, dropdown field, a name that is edited in place | Nothing | Any mark |
| Minus and plus in a number field, an icon inside a field | The sign itself glows: the background belongs to the field, not to the sign | A surface |
| Disabled or read-only control | Nothing | Any mark |

Glow is only a hover effect, and only of an interactive icon or text whose own block has no background. This rule is common for all applications: see "Glow" in `vendor/shared/docs/UI_GUIDE.md`. An icon that does nothing never glows, and nothing glows at rest.

Three rules for all of them:

- Exactly one mark. Never a lighter surface and a glow together, and never no mark at all.
- The color family stays. Purple gets lighter purple, neutral gets lighter neutral.
- The place stays. Nothing that is near the control moves.

A separate button with a fill that is not in a group also rises by 2 px. This is the shared "key" button.

### Shape of the spot

- The spot has a finished shape: a circle, a pill or the full cell up to the edge of the group. A half circle that floats inside a group is a mistake.
- Buttons that stand apart in a pill group (Back, Play, Forward) each have a round spot.
- Equal cells without gaps (`even`) fill the cell: round at the edge of the group, straight inside.

## 2. Other states

| State | Look |
| --- | --- |
| On or chosen | Accent fill with its paired text color. An icon without a surface gets the accent color. A text tab gets the accent text and a line at its bottom |
| Pressed now | The fill is a little stronger than on hover |
| Keyboard focus | A visible mark that is not a glow on a filled control: the edge line or the focus outline. An icon without a fill can glow |
| Disabled | Muted, stays in its place |
| Busy | The same button in the same size shows the work. Do not replace it with text |

A touch screen has no hover. Hover styles work only under `[data-ui-hover="true"]`.

## 3. Sizes

Use the steps from `src/theme.css`. Do not write other numbers.

| What | Steps |
| --- | --- |
| Text | 11 caption, 12 main, 14 section heading, 18 recording title, 9 only for a count on an icon |
| Weight | 400 and 600 |
| Controls | 22 dense rows, 26 usual, 32 large |
| Icons | 14, 16, 20, by the size of the control |
| Rows | 28 with one line, 44 with two |
| Play | 42 in the player, 32 in the mini player and on cards |
| Touch zone | At least 40 |
| Space | 4, 8, 12, 16, and 2 only inside a tight group |
| Corners | 6 for buttons, fields and rows, 12 for cards, panels and popups, full round for circles and pills |

Neighbor controls in one row have one height, one icon size and one center line.

## 4. Colors and separation

- The page is black (`#000000`). Controls are warm gray, the accent is lilac. Take colors only from the `--karatala-color-*` and `--app-*` variables.
- The accent means "on", "chosen" or the main action. Do not use it for decoration or hover.
- Red means an error or a deletion.
- Separate parts with space and fill. No borders and no inner lines. The only exception is the line under the chosen text tab.

## 5. Layout

- A control does not change its place or size when it turns on, gets busy or gets a longer value. Reserve the space.
- An error or a warning never moves the page. It is a floating notice with a short problem and one action beside it.
- A menu shows only the actions that can run now. Hide the others. A disabled item is allowed only when its text explains the reason.
- Side groups of the player are mirror images. Back, Play and Forward stay exactly in the center.
- A caption is not a button. A click on the name of a field does not press the control.
- Text does not go under a button and is not cut without `...`. Check at 360 and 412 px, at 100 and 150 percent.
- A list that still loads shows `PageLoading`. Never show an empty list or "nothing here" before the data came.
- A list that scrolls keeps its row of buttons in view at the top. When a marker name is edited and the screen keyboard is open, the details tabs and the marker tools scroll away to leave room for the rows, and the edited row moves one time to its place.
- Subtitles are for reading: rows without gaps, short lines joined into fragments by default. The list follows playback until the person scrolls away. The Auto-scroll button shows this state and brings the current line back.

## 6. New elements

1. Take the shared control from `@karatala/ui` or `@karatala/ui-rachana` with a standard size. Do not draw a similar one.
2. Pass `hover="color"` to each segment group.
3. If the shared control looks wrong, correct it there. Do not add a local style that hides the mistake in one place.
4. If you give a fill to a control that had none, remove its glow in the same change (`filter: none`). If you give it a color, check that the hover keeps this color.
5. Add the new state to the gallery (`?demo=gallery`) when the control is used in more than one place.

## 7. Checks before you say "done"

| Command | What it finds |
| --- | --- |
| `bun run check:hover` | Moves a real mouse over the buttons of the demo pages, menus and settings, and reads the final look. It finds a glow on a surface, no mark, a lost color, a segment that moves, an accent color on a plain icon. The interface server must run (`bun run dev:web`) |
| `bun run check:ui` | Hover rules in the sources that glow on a surface or work on touch |
| `bun test tests/hover-rule.test.ts tests/size-scale.test.ts` | Hover rules and sizes in the sources |

`check:hover` does not judge the shape of a spot, the taste of a color or a crowded layout. Look at the changed place yourself, with the mouse on it. It also does not open every dialog: hover the buttons of a changed dialog by hand.
