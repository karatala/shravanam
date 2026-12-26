/**
 * Layout of the Player tab. It depends only on the logical window size after interface scaling, not on the device name.
 * - phone: one column; the page scrolls (the phone layout).
 * - stacked: a portrait tablet; the player is at the top, the markers and queue panel fills the remaining height.
 * - split: a landscape tablet or a wide window; the player at the left, the panel at the right.
 * - triple: a very wide window; the queue at the left, the player in the middle, the markers at the right.
 */
export type PlayerStageMode = "phone" | "stacked" | "split" | "triple";

export function playerStageMode(width: number, height: number): PlayerStageMode {
  if (width >= 1600) return "triple";
  if (width >= 900 || (width >= 640 && width > height && height < 600)) return "split";
  if (width >= 700) return "stacked";
  return "phone";
}

/** Width of the side panel in the split and stacked layouts and of the markers column in the triple layout. */
export function playerPanelWidth(mode: PlayerStageMode, width: number) {
  return mode === "triple" || width >= 1200 ? 400 : width >= 1000 ? 340 : 300;
}

/** Below this width of the player column the control row has no room for Shuffle; the button then goes to the queue panel. */
export const shuffleRowWidth = 420;
