import { afterEach, expect, test } from "bun:test";
import { createBrowserPlayer } from "../src/browser-player";
import { canonical, DataError, defaultSettings, type Library, type LibraryRecord } from "../src/data/model";
import type { Binding, BrowserRecent, browserLibrary } from "../src/data/browser-store";
import type { PlaybackState } from "../src/playback";

class Media extends EventTarget {
  paused = true; currentTime = 0; duration = 240; readyState = 1; ended = false; error = null;
  src = ""; preservesPitch = true; defaultPlaybackRate = 1; playbackRate = 1; plays = 0; loads = 0;
  async play() { this.plays++; this.paused = false; this.dispatchEvent(new Event("play")); }
  pause() { if (this.paused) return; this.paused = true; this.dispatchEvent(new Event("pause")); }
  removeAttribute(name: string) { if (name === "src") this.src = ""; }
  load() { this.loads++; if (this.src) this.dispatchEvent(new Event("loadedmetadata")); }
}

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window"), originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
const players: Awaited<ReturnType<typeof createBrowserPlayer>>[] = [];
afterEach(async () => {
  for (const player of players.splice(0)) await player.dispose();
  if (originalWindow) Object.defineProperty(globalThis,"window",originalWindow); else Reflect.deleteProperty(globalThis,"window");
  if (originalDocument) Object.defineProperty(globalThis,"document",originalDocument); else Reflect.deleteProperty(globalThis,"document");
});

async function fixture() {
  Object.defineProperty(globalThis,"window",{configurable:true,value:new EventTarget()});
  Object.defineProperty(globalThis,"document",{configurable:true,value:Object.assign(new EventTarget(),{hidden:false})});
  let generation=0, records: LibraryRecord[]=[]; let recent: BrowserRecent[]=[];
  const saves: {binding:Binding;time:number}[]=[];let position=0;
  const library = {
    async playbackDefaults() { return {settings:{...defaultSettings},generation}; },
    async recentFiles() { return recent; },
    async rememberRecent(entries:BrowserRecent[]) { recent=entries; },
    async openMedia(file: File, mediaType:"audio"|"video", expected:number) {
      if(expected!==generation)throw new DataError("changed");
      records=[{id:"media",kind:"media",updatedAt:1,value:{title:file.name,file,mediaType,sourceId:null}},{id:"progress",kind:"progress",updatedAt:1,value:{mediaId:"media",position:0,duration:240,completed:false}}];
      return {mediaId:"media",progressId:"progress",generation};
    },
    async position() { return position; }, async tapeRate() { return 100; }, async audioEffects() { return undefined; },
    async saveProgress(binding:Binding,time:number) { if(binding.generation!==generation)throw new DataError("changed");saves.push({binding:{...binding},time}); },
    async snapshot():Promise<Library> { return {schemaVersion:1,records:structuredClone(records)}; },
    async rebindPlayback(binding:Binding,expected:string) {
      const media=records.find(record=>record.id===binding.mediaId),progress=records.find(record=>record.id===binding.progressId);
      if(media?.kind!=="media" || canonical({file:media.value.file,mediaType:media.value.mediaType,sourceId:media.value.sourceId})!==expected || progress?.kind!=="progress" || progress.value.mediaId!==binding.mediaId)return undefined;
      return {...binding,generation};
    },
  };
  const media = new Media(); let state:PlaybackState;
  const player=await createBrowserPlayer(media as unknown as HTMLVideoElement,value=>{state=value;},library as unknown as Awaited<ReturnType<typeof browserLibrary>>);players.push(player);
  const file=new File(["temporary file without persistent handle"],"lesson.mp3",{lastModified:12});
  await player.addFiles([{file}],false);
  media.currentTime=52;media.dispatchEvent(new Event("timeupdate"));
  return {player,media,file,saves,state:()=>state!,otherDevice(time:number){position=time;},merge(change?:(records:LibraryRecord[])=>LibraryRecord[]){generation++;if(change)records=change(records);}};
}

test("repeat and the A-B loop work in the browser player and a seek past B does not jump back",async()=>{
  const {player,media,state}=await fixture();
  expect(state()).toMatchObject({repeat:"off",abLoop:null}); expect(state().shuffle).toBeUndefined();
  await player.command({type:"ab-loop",id:"media"}); expect(state().abLoop).toEqual({start:52});
  media.currentTime=60; await player.command({type:"ab-loop",id:"media"});
  expect(state().abLoop).toEqual({start:52,end:60}); expect(media.currentTime).toBe(52);
  await new Promise(done=>setTimeout(done,50)); media.currentTime=60.02; await new Promise(done=>setTimeout(done,50)); expect(media.currentTime).toBe(52);
  media.currentTime=100; media.dispatchEvent(new Event("seeking")); await new Promise(done=>setTimeout(done,50)); expect(media.currentTime).toBe(100);
  await player.command({type:"ab-loop",id:"media"}); expect(state().abLoop).toBeNull();
  const plays=media.plays; media.currentTime=240; media.dispatchEvent(new Event("ended")); expect(media.plays).toBe(plays);
  await player.command({type:"repeat",value:"one"}); media.dispatchEvent(new Event("ended")); expect(media.currentTime).toBe(0); expect(media.plays).toBe(plays+1);
});

test("folder merge keeps a paused temporary File, URL and position without replay or reload",async()=>{
  const {player,media,file,saves,state,merge}=await fixture(),url=media.src,loads=media.loads;
  await player.beforeFolderMerge();
  expect(saves.at(-1)).toMatchObject({binding:{generation:0},time:52});
  await expect(player.command({type:"toggle"})).rejects.toThrow("changed");
  await expect(player.addFiles([{file}],false)).rejects.toThrow("changed");
  merge(records=>records.map(record=>record.kind==="media"?{...record,value:{...record.value,title:"Edited on another device"}}:record));
  await player.afterFolderMerge();
  expect(media.src).toBe(url); expect(media.loads).toBe(loads); expect(await (await fetch(url)).text()).toBe(await file.text());
  expect(state()).toMatchObject({currentId:"media",time:52,paused:true}); expect(media.plays).toBe(0);
  await player.flush(); expect(saves.at(-1)).toMatchObject({binding:{mediaId:"media",progressId:"progress",generation:1},time:52});
  await player.command({type:"toggle"}); expect(media.plays).toBe(1);
});

test("folder merge removes a deleted or replaced source rather than resurrecting its binding",async()=>{
  const {player,media,state,merge}=await fixture(); await player.beforeFolderMerge();
  merge(records=>records.filter(record=>record.kind!=="media")); await player.afterFolderMerge();
  expect(state()).toMatchObject({currentId:null,items:[],time:0,paused:true});expect(media.src).toBe("");expect(media.plays).toBe(0);
});

test("folder merge refuses active playback and releases its hold after a no-op import",async()=>{
  const {player,media,saves}=await fixture(); await player.command({type:"toggle"});
  await expect(player.beforeFolderMerge()).rejects.toThrow("changed");
  await player.command({type:"pause",value:true}); await player.beforeFolderMerge(); await player.afterFolderMerge();
  media.currentTime=67;await player.flush();expect(saves.at(-1)).toMatchObject({binding:{generation:0},time:67});
});

test("changes of other devices wait for a pause and move the open recording without playback",async()=>{
  const {player,media,state,otherDevice}=await fixture(),loads=media.loads;let calls=0;
  const action=async(openId?:string)=>{calls++;expect(openId).toBe("media");otherDevice(120);return {changed:true};};
  await player.command({type:"toggle"});expect(await player.joinDevices(action)).toBeNull();expect(calls).toBe(0);
  await player.command({type:"pause",value:true});expect(await player.joinDevices(action)).toEqual({changed:true});
  expect(media.currentTime).toBe(120);expect(state()).toMatchObject({currentId:"media",time:120,paused:true,error:null});expect(media.plays).toBe(1);expect(media.loads).toBe(loads);
  await expect(player.joinDevices(async()=>{throw new Error("No space");})).rejects.toThrow("No space");
  await player.command({type:"toggle"});expect(media.plays).toBe(2);
});
