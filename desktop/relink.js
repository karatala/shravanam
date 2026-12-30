import {createReadStream} from "node:fs";
import {realpath,stat} from "node:fs/promises";
import {createHash} from "node:crypto";
import {basename} from "node:path";
import {chooseSystemMedia} from "./system-file-picker.js";
import {mediaKind} from "../src/playback.ts";
import {canonical,DataError} from "../src/data/model.ts";
import {recordOf} from "./library-links.js";
import {compareContent} from "../src/data/content-identity.ts";
/** @import { LibraryStore } from "./types.d.ts" */
export async function inspectContent(/** @type {string} */ candidate) {
  const path=await realpath(candidate), before=await stat(path), kind=mediaKind(basename(path));
  if(!before.isFile()||!kind) throw new Error("Choose a supported audio or video file. / Выберите поддерживаемый аудио- или видеофайл.");
  const hash=createHash("sha256");for await(const chunk of createReadStream(path)) hash.update(chunk);
  const after=await stat(path);
  if(before.size!==after.size||before.mtimeMs!==after.mtimeMs) throw new DataError("changed");
  const key=createHash("sha256").update(path).update(`\0${after.size}\0${after.mtimeMs}`).digest("hex");
  return {path,key,kind,file:{name:basename(path),size:after.size,lastModified:Math.trunc(after.mtimeMs),sha256:hash.digest("hex")}};
}
export function createRelinker(/** @type {LibraryStore} */ library,choose=chooseSystemMedia) {
  /** @type {{ token: string, mediaId: string, entry: Awaited<ReturnType<typeof inspectContent>>, expected: string, generation: number } | null} */
  let pending=null;
  let sequence=0,busy=false;
  return async (/** @type {{ type: "choose", mediaId: string } | { type: "confirm", token: string }} */ command)=>{
    if(busy)throw new Error("Finish the file check first. / Дождитесь проверки файла.");
    busy=true;
    try{
      if(command.type==="choose"){
        pending=null;
        const media=recordOf(library.snapshot().records,"media",command.mediaId);
        if(!media||media.value.sourceId)throw new Error("Select a local recording first. / Сначала выберите локальную запись.");
        const expected=canonical(media),generation=library.generation(),paths=await choose(); if(!paths.length)return null;
        if(paths.length!==1)throw new Error("Choose one replacement file. / Выберите один файл для привязки.");
        const entry=await inspectContent(paths[0]);
        if(entry.kind!==media.value.mediaType)throw new Error("Choose the same media type as the original recording. / Выберите тот же тип медиа, что у исходной записи.");
        const token=`relink-${++sequence}`;
        pending={token,mediaId:media.id,entry,expected,generation};
        return {token,file:entry.file,kind:entry.kind,comparison:compareContent(media.value.file,entry.file)};
      }
      if(!pending||pending.token!==command.token)throw new DataError("changed");
      const selected=pending;
      const current=await inspectContent(selected.entry.path);
      if(canonical(current.file)!==canonical(selected.entry.file))throw new DataError("changed");
      await library.relinkFile(selected.mediaId,{...current,name:current.file.name},selected.generation,selected.expected);
      pending=null;return {saved:true};
    }finally{busy=false;}
  };
}
