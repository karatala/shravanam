import { readdir } from "node:fs/promises";
import { join } from "node:path";

/**
 * Identifies the installed packages. Git ignores node_modules, so the shared source fingerprint does not see a new installation.
 * The @karatala packages are copies of vendor/shared without a version change, so all their files count. For other packages the name and version in package.json are enough.
 */
export async function installedPackages(root) {
  const modules = join(root, "node_modules");
  const names = async folder => (await readdir(folder).catch(() => [])).sort();
  const files = [];
  for (const name of await names(modules)) {
    if (name === "@karatala") {
      const entries = await readdir(join(modules, name), { recursive: true, withFileTypes: true });
      files.push(...entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name)).sort());
    } else if (name.startsWith("@")) files.push(...(await names(join(modules, name))).map(child => join(modules, name, child, "package.json")));
    else files.push(join(modules, name, "package.json"));
  }
  const hash = new Bun.CryptoHasher("sha256").update(`bun ${Bun.version}`);
  for (const path of files) if (await Bun.file(path).exists()) hash.update(`\0${path}\0`).update(await Bun.file(path).arrayBuffer());
  return hash.digest("hex");
}
