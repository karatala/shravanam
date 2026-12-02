import { expect, test } from "bun:test";
import { sourceTabEmbedUrl } from "../src/source-tab";

test("the local browser tab embeds YouTube videos and playlists through the official player", () => {
  expect(sourceTabEmbedUrl("https://youtu.be/dQw4w9WgXcQ")).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ");
  expect(sourceTabEmbedUrl("https://www.youtube.com/playlist?list=PLabcdefgh")).toBe("https://www.youtube.com/embed?listType=playlist&list=PLabcdefgh");
  expect(sourceTabEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefgh")).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ?listType=playlist&list=PLabcdefgh");
});

test("a full site, search page or invalid address does not become an iframe", () => {
  for (const address of ["", "https://www.youtube.com/", "https://www.youtube.com/results?search_query=music", "https://example.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com@example.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&v=aaaaaaaaaaa", "http://www.youtube.com/watch?v=dQw4w9WgXcQ", "javascript:alert(1)"]) {
    expect(sourceTabEmbedUrl(address)).toBeUndefined();
  }
});
