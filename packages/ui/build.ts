import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";

const pkgDir = import.meta.dir;
const srcDir = join(pkgDir, "src");
const distDir = join(pkgDir, "dist");

type PackageManifest = {
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

function walkFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else acc.push(full);
  }
  return acc;
}

function resolveTscBin(): string {
  const candidates = [
    join(pkgDir, "node_modules/.bin/tsc"),
    join(pkgDir, "../../node_modules/.bin/tsc"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return "tsc";
}

function toPosix(path: string): string {
  return path.replaceAll("\\", "/");
}

function resolveAliasTarget(fromFile: string, aliasPath: string): string {
  const targetBase = join(distDir, aliasPath);
  const isDir = existsSync(targetBase) && statSync(targetBase).isDirectory();
  const targetFile = isDir ? join(targetBase, "index.js") : `${targetBase}.js`;
  const rel = toPosix(relative(dirname(fromFile), targetFile));
  return rel.startsWith(".") ? rel : `./${rel}`;
}

function rewriteDtsAliases(file: string): void {
  const original = readFileSync(file, "utf8");
  const rewritten = original
    .replace(
      /(from\s+)(["'])@\/([^"']+)\2/g,
      (_match, prefix: string, quote: string, spec: string) =>
        `${prefix}${quote}${resolveAliasTarget(file, spec)}${quote}`,
    )
    .replace(
      /(import\()(["'])@\/([^"']+)\2(\))/g,
      (_match, prefix: string, quote: string, spec: string, suffix: string) =>
        `${prefix}${quote}${resolveAliasTarget(file, spec)}${quote}${suffix}`,
    );
  if (rewritten !== original) writeFileSync(file, rewritten);
}

rmSync(distDir, { recursive: true, force: true });

const entrypoints = walkFiles(srcDir).filter(
  (file) =>
    (file.endsWith(".ts") || file.endsWith(".tsx")) &&
    !file.endsWith(".d.ts") &&
    !file.endsWith(".test.ts") &&
    !file.endsWith(".test.tsx") &&
    !file.endsWith("/test-utils.ts"),
);

const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8")) as PackageManifest;
const externalDeps = [
  ...Object.keys(pkg.dependencies ?? {}),
  ...Object.keys(pkg.peerDependencies ?? {}),
];
const external = [
  ...new Set([...externalDeps, ...externalDeps.map((dep) => `${dep}/*`), "react/jsx-runtime"]),
];

const buildResult = await Bun.build({
  entrypoints,
  root: srcDir,
  outdir: distDir,
  tsconfig: join(pkgDir, "tsconfig.build.json"),
  format: "esm",
  target: "browser",
  jsx: { runtime: "automatic", development: false },
  splitting: true,
  external,
});

if (!buildResult.success) {
  for (const log of buildResult.logs) console.error(log);
  process.exit(1);
}

const tsc = Bun.spawnSync([resolveTscBin(), "-p", "tsconfig.build.json"], {
  cwd: pkgDir,
  stdout: "inherit",
  stderr: "inherit",
});
if (tsc.exitCode !== 0) process.exit(tsc.exitCode);

for (const file of walkFiles(distDir).filter((f) => f.endsWith(".d.ts"))) {
  rewriteDtsAliases(file);
}

const themeSrcDir = join(srcDir, "theme");
const themeDistDir = join(distDir, "theme");
mkdirSync(themeDistDir, { recursive: true });
for (const file of readdirSync(themeSrcDir).filter((f) => f.endsWith(".css"))) {
  cpSync(join(themeSrcDir, file), join(themeDistDir, file));
}
