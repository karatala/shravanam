import {expect, test} from "bun:test";
import {mkdir,mkdtemp,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {extractLibraryMetadata} from "../desktop/youtube.js";
import {importYouTubeRecords, metadataOptions, normalizeYouTubeMaterials, shouldAutoLoadYouTubeMaterials} from "../src/youtube-library";
import {validateLibrary} from "../src/data/model";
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
test("optional subtitle failure keeps metadata and finishes the automatic import", async()=>{
  const {payload,calls}=await fixture("failed"); expect(calls).toHaveLength(2); expect(calls[0]).not.toContain("--write-subs"); expect(calls[1]).toContain("--write-subs");
  expect(metadataOptions.flags).toContain("--no-write-subs"); expect(payload).toMatchObject({description:"Available description",subtitles:null,acquisition:{subtitles:"failed",cover:"missing"}});
  expect(JSON.stringify(payload.diagnostics)).not.toContain("private.invalid");
  const records=importYouTubeRecords(library,"media",payload,"ru"); expect(records.some(record=>record.kind==="text"&&record.value.role==="description")).toBe(true);
  expect(shouldAutoLoadYouTubeMaterials(validateLibrary({schemaVersion:1,records:[...library.records,...records]}),"media","ru")).toBe(false);
});
test("missing captions are normal and an English fallback remains usable",async()=>{
  expect((await fixture("missing")).payload.acquisition.subtitles).toBe("missing");
  const {payload}=await fixture("ready"); expect(payload.acquisition.subtitles).toBe("ready"); expect(payload.subtitleLanguage).toBe("en");
  const malformed=normalizeYouTubeMaterials({videoId,chapters:[],description:"Kept",subtitles:"invalid subtitle text",thumbnail:"private.invalid"}); expect(malformed.subtitles).toBe(null); expect(malformed.acquisition).toEqual({subtitles:"failed",cover:"missing"}); expect(malformed.description).toBe("Kept");
});
