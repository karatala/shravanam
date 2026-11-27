import {createReadStream} from "node:fs";
import {realpath,stat} from "node:fs/promises";
import {createHash} from "node:crypto";
import {basename} from "node:path";
import {chooseSystemMedia} from "./system-file-picker.js";
import {mediaKind} from "../src/playback.ts";
import {canonical,DataError} from "../src/data/model.ts";
import {compareContent} from "../src/data/content-identity.ts";
export async function inspectContent(candidate) {
  const path=await realpath(candidate), before=await stat(path), kind=mediaKind(basename(path));
  if(!before.isFile()||!kind) throw new Error("Choose a supported audio or video file. / Выберите поддерживаемый аудио- или видеофайл.");
  const hash=createHash("sha256");for await(const chunk of createReadStream(path)) hash.update(chunk);
  const after=await stat(path);
  if(before.size!==after.size||before.mtimeMs!==after.mtimeMs) throw new DataError("changed");
  const key=createHash("sha256").update(path).update(`\0${after.size}\0${after.mtimeMs}`).digest("hex");
  return {path,key,kind,file:{name:basename(path),size:after.size,lastModified:Math.trunc(after.mtimeMs),sha256:hash.digest("hex")}};
}
export function createRelinker(library,choose=chooseSystemMedia) {
  let pending=null, sequence=0,busy=false;
  return async command=>{
    if(busy)throw new Error("Finish the file check first. / Дождитесь проверки файла.");
    busy=true;
    try{
      if(command.type==="choose"){
        pending=null;
        const media=library.snapshot().records.find(record=>record.id===command.mediaId&&record.kind==="media");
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
      await library.relinkFile(selected.mediaId,current,selected.generation,selected.expected);
      pending=null;return {saved:true};
    }finally{busy=false;}
  };
}
