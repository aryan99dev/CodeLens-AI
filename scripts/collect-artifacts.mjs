import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const releaseDir = path.join(root, "src-tauri", "target", "release");
const distDir = path.join(root, "dist");

const exeCandidates = ["codelens-ai.exe", "CodeLens AI.exe"];
const exePath = exeCandidates
  .map((name) => path.join(releaseDir, name))
  .find((candidate) => existsSync(candidate));

const nsisDir = path.join(releaseDir, "bundle", "nsis");
const installerName = existsSync(nsisDir)
  ? readdirSync(nsisDir).find((name) => name.toLowerCase().endsWith(".exe"))
  : undefined;
const installerPath = installerName ? path.join(nsisDir, installerName) : undefined;

if (!exePath || !installerPath) {
  console.error("Could not find the Tauri build output.");
  console.error(`Looked for: ${exeCandidates.join(", ")} and an NSIS installer.`);
  console.error("Run `npm run build:exe` after installing the Rust MSVC toolchain and VS Build Tools.");
  process.exit(1);
}

mkdirSync(distDir, { recursive: true });
copyFileSync(exePath, path.join(distDir, "codelens-ai.exe"));
copyFileSync(installerPath, path.join(distDir, "codelens-ai-setup.exe"));

console.log("Release artifacts:");
console.log(`  ${path.join(distDir, "codelens-ai.exe")}`);
console.log(`  ${path.join(distDir, "codelens-ai-setup.exe")}`);
