import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
cpSync(path.join(root, "site"), dist, { recursive: true });

const staticGames = {
  "pineapple-math": ["index.html", "src"],
  "spanish-jet": ["index.html", "src", "assets"],
  "space-game": ["index.html"],
  "tiny-tank-colony": ["index.html", "music"],
  "planet-factory": ["index.html", "game.js", "style.css"],
  "merchant-road": ["index.html", "assets", "core", "inventory", "world1", "world2"],
  "mictlan": ["index.html", "game.js", "assets", "manifest.webmanifest", "icon-512.png", "apple-touch-icon.png"],
};

for (const [slug, parts] of Object.entries(staticGames)) {
  const out = path.join(dist, slug);
  mkdirSync(out, { recursive: true });
  for (const part of parts) {
    cpSync(path.join(root, "games", slug, part), path.join(out, part), { recursive: true });
  }
  console.log(`static ${slug}`);
}

const viteGames = [
  { slug: "tank-builder", typecheck: true },
  { slug: "billy-bash", typecheck: true },
  { slug: "derby-dash", typecheck: true },
  { slug: "bolt-hull", typecheck: true },
  { slug: "whiskerwood", typecheck: false },
];

for (const { slug, typecheck } of viteGames) {
  const dir = path.join(root, "games", slug);
  if (!existsSync(path.join(dir, "node_modules", "vite"))) {
    console.log(`npm ci ${slug}`);
    execSync("npm ci", { cwd: dir, stdio: "inherit" });
  }
  if (typecheck) {
    console.log(`tsc ${slug}`);
    execSync("npx tsc --noEmit", { cwd: dir, stdio: "inherit" });
  }
  const out = path.join(dist, slug);
  console.log(`vite ${slug}`);
  execSync(`npx vite build --outDir ${JSON.stringify(out)} --emptyOutDir`, {
    cwd: dir,
    stdio: "inherit",
  });
}

console.log(`built ${dist}`);
