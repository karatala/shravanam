import { expect, test } from "bun:test";
import { playerPanelWidth, playerStageMode } from "../src/player-stage";

test("the player layout follows the logical window size", () => {
  expect(playerStageMode(412, 860)).toBe("phone");
  expect(playerStageMode(512, 683)).toBe("phone");
  expect(playerStageMode(768, 1024)).toBe("stacked");
  expect(playerStageMode(683, 512)).toBe("split");
  expect(playerStageMode(1024, 768)).toBe("split");
  expect(playerStageMode(1280, 800)).toBe("split");
  expect(playerStageMode(1920, 1000)).toBe("triple");
});

test("a phone on its side splits from 600 px, also at 150 percent", () => {
  expect(playerStageMode(600, 400)).toBe("split");
  expect(playerStageMode(610, 275)).toBe("split");
  expect(playerStageMode(582, 262)).toBe("phone");
  expect(playerStageMode(533, 240)).toBe("phone");
  expect(playerStageMode(640, 400)).toBe("split");
  expect(playerStageMode(850, 650)).toBe("stacked");
});

test("the side panel is 300 to 400 px wide, and 42 percent on a phone on its side", () => {
  expect(playerPanelWidth("split", 683)).toBe(287);
  expect(playerPanelWidth("split", 533)).toBe(224);
  expect(playerPanelWidth("split", 610, 275)).toBe(220);
  expect(playerPanelWidth("split", 800)).toBe(300);
  expect(playerPanelWidth("split", 1024)).toBe(340);
  expect(playerPanelWidth("split", 1280)).toBe(400);
  expect(playerPanelWidth("triple", 1920)).toBe(400);
});
