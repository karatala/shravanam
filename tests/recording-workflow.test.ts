import { expect, test } from "bun:test";
import { filenameSourceId, sourceFileId, validSourceIdRules } from "../src/source-file-id";
import { playlistTrackTitle } from "../src/playlist-view";
import { timestampChapters } from "../src/timestamp-import";
import { createPlaybackReturn } from "../src/playback-return";
import { playlistAddress } from "../src/sources";
import { recordingShare } from "../src/recording-share";
import { validateLibrary } from "../src/data/model";

test("filename source IDs are exact, and alternate sites use explicit rules", () => {
  const rules = [{ host:"talks.example.org", prefix:"talk", segment:1 }];
  expect(validSourceIdRules(rules)).toBe(true);
  expect(validSourceIdRules([...rules, {host:"video.example.org",prefix:"talk",query:"id"}])).toBe(false);
  expect(filenameSourceId("yt_dQw4w9WgXcQ - Sample.m4a")).toBe(sourceFileId("https://youtu.be/dQw4w9WgXcQ?t=25", rules));
  expect(filenameSourceId("talk_Session_399.opus")).toBe(sourceFileId("https://talks.example.org/recordings/Session_399", rules));
  expect(sourceFileId("https://talks.example.org.other.net/recordings/Session_399", rules)).toBeUndefined();
  expect(playlistAddress("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLreview1234567890")).toBe("https://www.youtube.com/playlist?list=PLreview1234567890");
});

test("share separates a canonical video link from text and local-only recordings", () => {
  const library = validateLibrary({schemaVersion:1,records:[
    {id:"source-video",kind:"source",updatedAt:1,value:{sourceType:"video",title:"Public video",url:"https://youtu.be/dQw4w9WgXcQ?t=25&si=tracking"}},
    {id:"online-recording",kind:"media",updatedAt:1,value:{title:"Public video",mediaType:"video",file:null,sourceId:"source-video"}},
    {id:"local-recording",kind:"media",updatedAt:1,value:{title:"Local recording",mediaType:"audio",file:null,sourceId:null}},
    {id:"recording-note",kind:"note",updatedAt:1,value:{targetId:"online-recording",time:null,text:"Saved note"}},
  ]});
  const shared = recordingShare(library,"online-recording");
  expect(shared.videoUrl).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  expect(shared.text).toContain("Saved note");
  expect(recordingShare(library,"local-recording")).toEqual({title:"Local recording",text:"Local recording",videoUrl:null});
});

test("timestamp import accepts inline comments and uses existing starts as chapter boundaries", () => {
  // The Note tab adds the times of a pasted note as bookmarks; text without a time gives nothing.
  expect(timestampChapters(["12:30 A thought\nno time here 25%\n[1:02] Example"], 1000, []).map(entry => [entry.start, entry.title])).toEqual([[62, "Example"], [750, "A thought"]]);
  expect(timestampChapters(["Plain note, 5 of 10"], 1000, [])).toEqual([]);
  expect(timestampChapters(["0:00 – Opening\n[1:12] – Already saved", "See 00:25 First example | 01:45 Second example\n1:60 invalid\n2:01 outside"], 120, [72])).toEqual([
    {start:0,end:25,title:"Opening"}, {start:25,end:72,title:"First example"}, {start:105,end:120,title:"Second example"},
  ]);
});

test("short playlist titles remove repeated words across punctuation", () => {
  expect(playlistTrackTitle('«Audio (Course)» - Opening lesson', 'Audio - Course')).toBe('Opening lesson');
  expect(playlistTrackTitle('Opening lesson [Audio, Course]', 'AUDIO COURSE')).toBe('Opening lesson');
  expect(playlistTrackTitle('Источник Вечного Наслаждения: Предисловие.', '«Источник Вечного Наслаждения»')).toBe('Предисловие.');
  expect(playlistTrackTitle('［ИСТОЧНИК (ВЕЧНОГО) НАСЛАЖДЕНИЯ］：Глава 2 [Источник Вечного Наслаждения].', '«Источник Вечного Наслаждения»')).toBe('Глава 2');
  expect(playlistTrackTitle('Источник Вечного Наслаждения — (Глава 1)', '«Источник Вечного Наслаждения»')).toBe('(Глава 1)');
  expect(playlistTrackTitle('Другой источник вдохновения', '«Источник Вечного Наслаждения»')).toBe('Другой источник вдохновения');
  expect(playlistTrackTitle('Audio Course', 'Audio Course')).toBe('Audio Course');
});

test("only a sufficiently long continuous segment replaces the navigation return point", () => {
  const tracker = createPlaybackReturn(), sample = (time:number, now:number) => tracker.sample({id:"track",time,now,paused:false,speed:1}, 1);
  for (let second = 0; second <= 65; second++) expect(sample(second, second * 1000)).toEqual([]);
  tracker.sample({id:"track",time:65,now:65500,paused:true,speed:1}, 1);
  expect(tracker.beforeSeek(1)).toEqual([65]);
  expect(sample(20, 66000)).toEqual([65]);
  expect(sample(21, 67000)).toEqual([65]);
  expect(tracker.beforeSeek(1)).toEqual([65]);
  expect(sample(190, 68000)).toEqual([65]);
});

test("return history keeps three recent points per recording across interface restarts", () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key:string) => values.get(key) ?? null, setItem: (key:string, value:string) => { values.set(key, value); } };
  const tracker = createPlaybackReturn(storage);
  let clock = 0;
  for (const start of [0, 100, 200, 300]) {
    for (let second = 0; second <= 60; second++) tracker.sample({id:"track",time:start+second,now:clock++*1000,paused:false,speed:1},1);
    tracker.beforeSeek(1);
  }
  expect(tracker.recent("track")).toEqual([360,260,160]);
  expect(createPlaybackReturn(storage).recent("track")).toEqual([360,260,160]);
  expect(createPlaybackReturn(storage).recent("another")).toEqual([]);
});
