import {validFile, type FileIdentity} from "./model";
import { utf8Bytes } from "./utf8";
const constants = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
const rotate = (value:number,bits:number) => value >>> bits | value << (32-bits);
export class ContentHash {
  private state = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]);
  private block = new Uint8Array(64);
  private used = 0;
  private bytes = 0;
  private ended = false;
  private compress(input:Uint8Array) {
    const words = new Uint32Array(64), view = new DataView(input.buffer,input.byteOffset,64);
    for(let idx=0;idx<16;idx++) words[idx]=view.getUint32(idx*4);
    for(let idx=16;idx<64;idx++){ const first=words[idx-15], second=words[idx-2]; words[idx]=(words[idx-16]+(rotate(first,7)^rotate(first,18)^first>>>3)+words[idx-7]+(rotate(second,17)^rotate(second,19)^second>>>10))>>>0; }
    let [one,two,three,four,five,six,seven,eight]=this.state;
    for(let idx=0;idx<64;idx++){
      const first=(eight+(rotate(five,6)^rotate(five,11)^rotate(five,25))+(five&six^~five&seven)+constants[idx]+words[idx])>>>0;
      const second=((rotate(one,2)^rotate(one,13)^rotate(one,22))+(one&two^one&three^two&three))>>>0;
      eight=seven;seven=six;six=five;five=(four+first)>>>0;four=three;three=two;two=one;one=(first+second)>>>0;
    }
    const result=[one,two,three,four,five,six,seven,eight]; for(let idx=0;idx<8;idx++) this.state[idx]=(this.state[idx]+result[idx])>>>0;
  }
  update(input:Uint8Array) {
    if(this.ended || !Number.isSafeInteger(this.bytes+input.length)) throw new Error("File hash is unavailable");
    this.bytes+=input.length;
    for(let offset=0;offset<input.length;){
      const count=Math.min(64-this.used,input.length-offset); this.block.set(input.subarray(offset,offset+count),this.used);this.used+=count;offset+=count;
      if(this.used===64){this.compress(this.block);this.used=0;}
    }
  }
  digest() {
    if(this.ended) throw new Error("File hash has already finished");
    this.ended=true;this.block[this.used++]=128;
    if(this.used>56){for(let index=this.used;index<64;index++)this.block[index]=0;this.compress(this.block);this.used=0;}
    for(let index=this.used;index<56;index++)this.block[index]=0; const view=new DataView(this.block.buffer);view.setUint32(56,Math.floor(this.bytes/0x20000000));view.setUint32(60,(this.bytes*8)>>>0);this.compress(this.block);
    return Array.from(this.state,value=>value.toString(16).padStart(8,"0")).join("");
  }
}
export async function hashContent(stream:ReadableStream<Uint8Array>,signal?:AbortSignal,progress?:(bytes:number)=>void) {
  const reader=stream.getReader(), hash=new ContentHash();
  let bytes=0,yieldedAt=Date.now();const cancel=()=>{void reader.cancel().catch(()=>{});};signal?.addEventListener("abort",cancel,{once:true});
  try {while(true){signal?.throwIfAborted();const chunk=await reader.read();signal?.throwIfAborted();if(chunk.done)break;hash.update(chunk.value);bytes+=chunk.value.length;progress?.(bytes);if(Date.now()-yieldedAt>=16){await new Promise(done=>setTimeout(done,0));yieldedAt=Date.now();}}signal?.throwIfAborted();return hash.digest();}
  finally {signal?.removeEventListener("abort",cancel);await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export type RelinkComparison = "same" | "changed" | "unverified";
export function compareContent(previous:FileIdentity|null,next:FileIdentity):RelinkComparison {
  if(!validFile(next)||!next.sha256) throw new Error("Select and check an audio or video file first. / Сначала выберите и проверьте аудио- или видеофайл.");
  return previous?.sha256 ? previous.sha256===next.sha256 ? "same":"changed" : "unverified";
}
export type RelinkPreview = {token:string;file:FileIdentity;kind:"audio"|"video";comparison:RelinkComparison};

/** SHA-256 of a text. The packaged Android runtime replaces it with native code, because its interpreter needs too much time for it. */
export const textHash = { digest(value: string) { const hash = new ContentHash(); hash.update(utf8Bytes(value)); return hash.digest(); } };
