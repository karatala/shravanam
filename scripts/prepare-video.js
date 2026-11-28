import { writeFile } from "node:fs/promises";
import ts from "typescript";
export async function prepareVideoAssets(directory) {
  const output = await Bun.build({ entrypoints: ["src/android-media-runtime.ts"], format: "iife", target: "browser" });
  if (!output.success) throw new Error(`Cannot prepare Android media metadata. ${output.logs.join("\n")}`);
  const script = ts.transpileModule(await output.outputs[0].text(), { compilerOptions: { target: ts.ScriptTarget.ES5, module: ts.ModuleKind.None, downlevelIteration: true } }).outputText;
  await writeFile(`${directory}/shravanam_media.js`, script);
}
