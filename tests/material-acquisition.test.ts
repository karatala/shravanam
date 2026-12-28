import {expect, test} from "bun:test";
import {mkdir,mkdtemp,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {extractLibraryMetadata} from "../desktop/youtube.js";
import {importYouTubeRecords, metadataOptions, normalizeYouTubeMaterials, shouldAutoLoadYouTubeMaterials} from "../src/youtube-library";
import {validateLibrary} from "../src/data/model";
import {allowMaterialAttempt, materialRetryDelay, rememberMaterialAttempt} from "../src/material-attempts";
const videoId="jNQXAC9IVRw",url=`https://www.youtube.com/watch?v=${videoId}`;
const library=validateLibrary({schemaVersion:1,records:[{id:"source",kind:"source",updatedAt:1,value:{url,sourceType:"video",title:"Video"}},{id:"media",kind:"media",updatedAt:1,value:{title:"Video",mediaType:"video",file:null,sourceId:"source"}}]});
async function fixture(captions: "failed"|"missing"|"ready") {
  await mkdir(resolve("tmp"),{recursive:true}); const temporaryRoot=await mkdtemp(join(resolve("tmp"),"metadata-phases-")); const calls:string[][]=[];
  const payload=await extractLibraryMetadata(url,"ru",undefined,{}, {temporaryRoot,findDownloader:async()=>"yt-dlp",fetchCover:async()=>null,execFile:(_executable:string,args:string[],_options:unknown,done:(problem:Error|null,output?:string,stderr?:string)=>void)=>{
    calls.push(args); const caption=args.includes("--write-subs");
    if(caption&&captions==="failed") {done(new Error("Caption request failed"),"","HTTP 429 at https://private.invalid/?sig=hidden");return;}
    void(async()=>{if(caption&&captions==="ready")await writeFile(join(args[args.indexOf("-P")+1],"track.en.vtt"),"WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nSaved\n");done(null,JSON.stringify({id:videoId,description:"Available description",chapters:[{start_time:0,title:"One"}],duration:10}));})();
  }});
  return {payload:normalizeYouTubeMaterials(payload),calls};
}
test("failed subtitles (HTTP 429) keep description and chapters, leave no marker and allow a later automatic retry", async()=>{
  const {payload,calls}=await fixture("failed"); expect(calls).toHaveLength(2); expect(calls[0]).not.toContain("--write-subs"); expect(calls[1]).toContain("--write-subs");
  expect(metadataOptions.flags).toContain("--no-write-subs"); expect(payload).toMatchObject({description:"Available description",subtitles:null,acquisition:{subtitles:"failed",cover:"missing"}});
  expect(JSON.stringify(payload.diagnostics)).not.toContain("private.invalid");
  const records=importYouTubeRecords(library,"media",payload,"ru"); expect(records.some(record=>record.kind==="text"&&record.value.role==="description")).toBe(true);
  expect(records.some(record=>record.kind==="chapter")).toBe(true);
  expect(records.some(record=>record.kind==="youtube-materials")).toBe(false);
  const saved=validateLibrary({schemaVersion:1,records:[...library.records,...records]});
  expect(shouldAutoLoadYouTubeMaterials(saved,"media","ru")).toBe(true);
  // The retry keeps the attempt rule: once per recording and language in six hours.
  const values=new Map<string,string>(), storage={getItem:(name:string)=>values.get(name)??null,setItem:(name:string,value:string)=>{values.set(name,value);}};
  rememberMaterialAttempt("media","ru",storage,1000);
  expect(allowMaterialAttempt("media","ru",storage,1000+materialRetryDelay-1)).toBe(false);
  expect(allowMaterialAttempt("media","ru",storage,1000+materialRetryDelay)).toBe(true);
  // A later successful import adds the subtitles and the marker without a second description or chapter.
  const {payload:ready}=await fixture("ready"), again=importYouTubeRecords(saved,"media",ready,"ru");
  expect(again.map(record=>record.kind).sort()).toEqual(["text","youtube-materials"]);
});
test("missing subtitles are final and write the marker", async()=>{
  const {payload}=await fixture("missing"), records=importYouTubeRecords(library,"media",payload,"ru");
  expect(shouldAutoLoadYouTubeMaterials(validateLibrary({schemaVersion:1,records:[...library.records,...records]}),"media","ru")).toBe(false);
});
test("missing captions are normal and an English fallback remains usable",async()=>{
  expect((await fixture("missing")).payload.acquisition.subtitles).toBe("missing");
  const {payload}=await fixture("ready"); expect(payload.acquisition.subtitles).toBe("ready"); expect(payload.subtitleLanguage).toBe("en");
  const malformed=normalizeYouTubeMaterials({videoId,chapters:[],description:"Kept",subtitles:"invalid subtitle text",thumbnail:"private.invalid"}); expect(malformed.subtitles).toBe(null); expect(malformed.acquisition).toEqual({subtitles:"failed",cover:"missing"}); expect(malformed.description).toBe("Kept");
});
test("automatic captions are asked as SRT first and the SRT file is used", async()=>{
  expect(metadataOptions.values["--sub-format"]).toBe("srt/vtt");
  await mkdir(resolve("tmp"),{recursive:true}); const temporaryRoot=await mkdtemp(join(resolve("tmp"),"metadata-srt-"));
  // The preferred language is saved before YouTube refuses the translated English track with HTTP 429.
  const payload=normalizeYouTubeMaterials(await extractLibraryMetadata(url,"ru",undefined,{}, {temporaryRoot,findDownloader:async()=>"yt-dlp",fetchCover:async()=>null,execFile:(_executable:string,args:string[],_options:unknown,done:(problem:Error|null,output?:string,stderr?:string)=>void)=>{
    if(!args.includes("--write-subs")) {done(null,JSON.stringify({id:videoId,description:"",chapters:[],duration:10}));return;}
    void writeFile(join(args[args.indexOf("-P")+1],"track.ru.srt"),"1\n00:00:03,360 --> 00:00:08,400\nглава 3 текст\n\n2\n00:00:06,240 --> 00:00:12,440\n8\n").then(()=>done(new Error("Caption request failed"),"","HTTP 429"));
  }}));
  expect(payload.acquisition.subtitles).toBe("ready"); expect(payload.subtitleLanguage).toBe("ru");
  const track=importYouTubeRecords(library,"media",payload,"ru").find(record=>record.kind==="text"&&record.value.role==="subtitle");
  expect(track?.kind==="text"?track.value.cues.map(cue=>cue.text):[]).toEqual(["глава 3 текст","8"]);
});
