import { expect, test } from "bun:test";
import { filenameSourceId, sourceFileId, validSourceIdRules } from "../src/source-file-id";
import { playlistTrackTitle } from "../src/playlist-view";
import { timestampChapters } from "../src/timestamp-import";
import { createPlaybackReturn } from "../src/playback-return";
import { playlistAddress } from "../src/sources";

test("filename source IDs are exact, and alternate sites use explicit rules", () => {
  const rules = [{ host:"talks.example.org", prefix:"talk", segment:1 }];
  expect(validSourceIdRules(rules)).toBe(true);
  expect(validSourceIdRules([...rules, {host:"video.example.org",prefix:"talk",query:"id"}])).toBe(false);
  expect(filenameSourceId("yt_dQw4w9WgXcQ - Sample.m4a")).toBe(sourceFileId("https://youtu.be/dQw4w9WgXcQ?t=25", rules));
  expect(filenameSourceId("talk_Session_399.opus")).toBe(sourceFileId("https://talks.example.org/recordings/Session_399", rules));
  expect(sourceFileId("https://talks.example.org.other.net/recordings/Session_399", rules)).toBeUndefined();
  expect(playlistAddress("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLreview1234567890")).toBe("https://www.youtube.com/playlist?list=PLreview1234567890");
});

test("timestamp import accepts inline comments and uses existing starts as chapter boundaries", () => {
  expect(timestampChapters(["0:00 – Opening\n[1:12] – Already saved", "See 00:25 First example | 01:45 Second example\n1:60 invalid\n2:01 outside"], 120, [72])).toEqual([
    {start:0,end:25,title:"Opening"}, {start:25,end:72,title:"First example"}, {start:105,end:120,title:"Second example"},
  ]);
});

test("compact playlist titles remove repeated words across punctuation", () => {
  expect(playlistTrackTitle('«Audio (Course)» - Opening lesson', 'Audio - Course')).toBe('Opening lesson');
  expect(playlistTrackTitle('Opening lesson [Audio, Course]', 'AUDIO COURSE')).toBe('Opening lesson');
  expect(playlistTrackTitle('Audio Course', 'Audio Course')).toBe('Audio Course');
});

test("only a sufficiently long continuous segment replaces the navigation return point", () => {
  const tracker = createPlaybackReturn(), sample = (time:number, now:number) => tracker.sample({id:"track",time,now,paused:false,speed:1}, 1);
  for (let second = 0; second <= 65; second++) expect(sample(second, second * 1000)).toBeUndefined();
  tracker.sample({id:"track",time:65,now:65500,paused:true,speed:1}, 1);
  expect(tracker.beforeSeek(1)).toBe(65);
  expect(sample(20, 66000)).toBe(65);
  expect(sample(21, 67000)).toBe(65);
  expect(tracker.beforeSeek(1)).toBe(65);
  expect(sample(190, 68000)).toBe(65);
});
