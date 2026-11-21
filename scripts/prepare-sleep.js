import { writeFile } from "node:fs/promises";
import ts from "typescript";

export async function prepareSleepAssets(directory) {
  const output = await Bun.build({ entrypoints: ["src/android-sleep-runtime.ts"], format: "iife", target: "browser" });
  if (!output.success) throw new Error(`Cannot prepare the Android sleep timer. ${output.logs.join("\n")}`);
  const bundle = await output.outputs[0].text();
  // Rhino uses its interpreter on all supported Android architectures.
  const script = ts.transpileModule(bundle, { compilerOptions: { target: ts.ScriptTarget.ES5, module: ts.ModuleKind.None } }).outputText;
  await writeFile(`${directory}/shravanam_sleep.js`, script);

  // Mono 16-bit brown noise at 8 kHz. The adapter trims/fades it to the chosen duration.
  const samples = Buffer.alloc(8000 * 30 * 2);
  let seed = 1, level = 0;
  for (let idx = 0; idx < samples.length / 2; idx++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    level = (level + 0.02 * (seed / 2147483648 - 1)) / 1.02;
    samples.writeInt16LE(Math.round(Math.max(-1, Math.min(1, level * 3.5)) * 32767), idx * 2);
  }
  await writeFile(`${directory}/shravanam_sleep_noise.pcm`, samples);
}
