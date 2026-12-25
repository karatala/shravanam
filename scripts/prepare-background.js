import {writeFile} from "node:fs/promises";
import ts from "typescript";

export async function prepareBackgroundAssets(directory) {
  for (const [entry,name] of [["src/android-background-runtime.ts","background"],["src/android-transfer-runtime.ts","transfers"],["src/android-source-feeds-runtime.ts","feeds"],["src/android-library-runtime.ts","library"]]) {
    const output=await Bun.build({entrypoints:[entry],format:"iife",target:"browser"});
    if(!output.success)throw new Error(`Cannot prepare Android background work. ${output.logs.join("\n")}`);
    const script=ts.transpileModule(await output.outputs[0].text(),{compilerOptions:{target:ts.ScriptTarget.ES5,module:ts.ModuleKind.None,downlevelIteration:true}}).outputText;
    await writeFile(`${directory}/shravanam_${name}.js`,script);
  }
}
