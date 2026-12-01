import { expect, test } from "bun:test";
import { initialPlaybackState } from "../src/playback";
import { boundPlaybackMediaId, playbackCardAction, samePlaybackTarget } from "../src/playback-target";
import { validateLibrary } from "../src/data/model";
const url = "https://www.youtube.com/watch?v=jNQXAC9IVRw";
const library = validateLibrary({schemaVersion:1,records:[{id:"source",kind:"source",updatedAt:1,value:{sourceType:"video",url,title:"Video"}},{id:"online",kind:"media",updatedAt:1,value:{title:"Video",mediaType:"video",file:null,sourceId:"source"}},{id:"copy",kind:"media",updatedAt:1,value:{title:"Video",mediaType:"audio",file:null,sourceId:"source"}}]});
test("card playback keeps the current recording and toggles pause or resume without reopening", () => {
  const playback = {...initialPlaybackState(),currentId:"private-native-id",libraryMediaId:"online",paused:false,time:85};
  expect(playbackCardAction(playback,{mediaId:"online"},library)).toBe("pause");
  expect(playbackCardAction({...playback,paused:true},{mediaId:"online"},library)).toBe("resume");
  expect(playbackCardAction(playback,{mediaId:"other"},library)).toBe("open");
  expect(playback.time).toBe(85);
});
test("offline aliases and public URL variants share logical playback while titles never establish identity", () => {
  const playback = {...initialPlaybackState(),currentId:"download-hash",libraryMediaId:"copy",paused:false,offline:true};
  expect(samePlaybackTarget(playback,{mediaId:"online"},library)).toBe(true);
  expect(playbackCardAction(playback,{url:"https://youtu.be/jNQXAC9IVRw?t=10"},library)).toBe("pause");
  expect(playbackCardAction(playback,{url:"https://youtube.com/watch?v=dQw4w9WgXcQ"},library)).toBe("open");
  expect(playbackCardAction({...playback,currentId:null},{mediaId:"online"},library)).toBe("open");
  expect(playbackCardAction(undefined,{mediaId:"online"},library)).toBe("open");
});
test("standalone local cards can use the current app-owned file identity", () => {
  const playback = {...initialPlaybackState(),currentId:"local-file",paused:true};
  expect(playbackCardAction(playback,{currentId:"local-file"})).toBe("resume");
  expect(playbackCardAction(playback,{currentId:"different-file"})).toBe("open");
});
test("private binding projection exposes only an exact existing media reference without title guesses", () => {
  expect(boundPlaybackMediaId("native-copy",{"native-copy":{mediaId:"copy"}},library)).toBe("copy");
  expect(boundPlaybackMediaId("same-name",{"native-copy":{mediaId:"copy"}},library)).toBeUndefined();
  expect(boundPlaybackMediaId("removed",{removed:{mediaId:"missing"}},library)).toBeUndefined();
  expect(boundPlaybackMediaId("source",{source:{mediaId:"source"}},library)).toBeUndefined();
  expect(boundPlaybackMediaId("__proto__",{},library)).toBeUndefined();
  expect(boundPlaybackMediaId("native-copy",undefined,undefined)).toBeUndefined();
});
