import { copyFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const symbolsFile = path.join(projectRoot, "src", "backend", "data", "symbols.json");
const sourceDirectory = path.join(
  projectRoot,
  "src",
  "backend",
  "images",
  "EN-symbols",
);
const targetDirectory = path.join(projectRoot, "public", "symbols");
const data = JSON.parse(await readFile(symbolsFile, "utf8"));

await mkdir(targetDirectory, { recursive: true });

for (const symbol of data.symbols) {
  const filename = path.basename(symbol.image);

  if (!filename.endsWith(".svg")) {
    throw new Error(`Invalid image path for symbol "${symbol.id}": ${symbol.image}`);
  }

  await copyFile(
    path.join(sourceDirectory, filename),
    path.join(targetDirectory, filename),
  );
}
