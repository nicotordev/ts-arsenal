import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { detectNativeDependencies, NATIVE_DEPENDENCY_MAP, type PackageJson } from "./native-deps";

interface PlatformTarget {
  readonly id: "linux-x64" | "win32-x64";
  readonly bunTarget: "bun-linux-x64" | "bun-windows-x64";
  readonly extension: "" | ".exe";
  readonly excludedPlatforms: readonly string[];
}

const TARGETS: readonly PlatformTarget[] = [
  {
    id: "linux-x64",
    bunTarget: "bun-linux-x64",
    extension: "",
    excludedPlatforms: ["win32", "darwin", "musl", "arm64"],
  },
  {
    id: "win32-x64",
    bunTarget: "bun-windows-x64",
    extension: ".exe",
    excludedPlatforms: ["linux", "darwin", "arm64", "ia32"],
  },
];

const NATIVE_ADDON_EXTENSION = ".node";

async function directoryExists(targetPath: string): Promise<boolean> {
  try {
    const info = await stat(targetPath);
    return info.isDirectory();
  } catch {
    return false;
  }
}

/** Keeps only the files whose path (relative to the source folder) is platform-neutral or target-specific. */
function platformFilter(
  sourcePath: string,
  excludedPlatforms: readonly string[],
): (currentPath: string) => boolean {
  return (currentPath: string) => {
    const segments = relative(sourcePath, currentPath).split(sep);
    return !segments.some((segment) =>
      excludedPlatforms.some((excluded) => segment.includes(excluded)),
    );
  };
}

async function containsNativeAddon(directoryPath: string): Promise<boolean> {
  const entries = await readdir(directoryPath, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = join(directoryPath, entry.name);
    if (entry.isDirectory()) {
      if (await containsNativeAddon(entryPath)) {
        return true;
      }
    } else if (entry.name.endsWith(NATIVE_ADDON_EXTENSION)) {
      return true;
    }
  }
  return false;
}

/**
 * Copies the native folders of a target platform into a staging directory and
 * returns the staged paths to embed as compile assets.
 */
async function stageNativeAssets(
  stageDir: string,
  folders: ReadonlySet<string>,
  target: PlatformTarget,
): Promise<string[]> {
  const assets: string[] = [];
  for (const folder of folders) {
    const sourcePath = resolve("node_modules", folder);
    if (!(await directoryExists(sourcePath))) {
      console.warn(
        `[WARN] Native directory not found in node_modules: ${sourcePath}`,
      );
      continue;
    }

    const stagedPath = join(stageDir, "node_modules", folder);
    await mkdir(dirname(stagedPath), { recursive: true });
    await cp(sourcePath, stagedPath, {
      recursive: true,
      filter: platformFilter(sourcePath, target.excludedPlatforms),
    });
    assets.push(stagedPath);
  }
  return assets;
}

async function compileProject(): Promise<void> {
  const pkgFile = Bun.file("package.json");
  if (!(await pkgFile.exists())) {
    console.error("[ERROR] package.json not found in the project root.");
    process.exit(1);
  }

  const pkg: PackageJson = await pkgFile.json();
  const rawName = pkg.name ?? "cli-app";
  const binaryName = rawName.includes("/")
    ? (rawName.split("/").pop() ?? "cli-app")
    : rawName;
  const entrypoint = resolve(pkg.main ?? "src/index.ts");

  // Identify registered native dependencies used by this project
  const detectedNatives = detectNativeDependencies(pkg);

  const foldersToStage = new Set<string>(
    detectedNatives.flatMap((dep) => NATIVE_DEPENDENCY_MAP[dep] ?? []),
  );

  console.log(`Starting compilation for: ${binaryName}`);
  console.log(`Entry point: ${entrypoint}`);
  console.log(
    `Embedded native dependencies: ${
      detectedNatives.length > 0
        ? detectedNatives.join(", ")
        : "None (Single standalone binary)"
    }`,
  );

  // Clean previous build artifacts
  await rm("dist", { recursive: true, force: true });

  for (const target of TARGETS) {
    const outputDir = join("dist", target.id);
    const outputBinary = join(outputDir, `${binaryName}${target.extension}`);
    const stageDir = join(outputDir, ".stage");

    await mkdir(outputDir, { recursive: true });

    try {
      const assets = await stageNativeAssets(stageDir, foldersToStage, target);

      if (assets.length > 0 && !(await containsNativeAddon(stageDir))) {
        console.warn(
          `[WARN] No native addon (${NATIVE_ADDON_EXTENSION}) found for ${target.id}. ` +
            "Install the target platform binaries before compiling.",
        );
      }

      const buildResult = await Bun.build({
        entrypoints: [entrypoint],
        compile: {
          target: target.bunTarget,
          outfile: outputBinary,
          assets,
        },
        minify: true,
        sourcemap: "none",
      });

      if (!buildResult.success) {
        console.error(`[ERROR] Compilation failed for ${target.id}:`);
        for (const log of buildResult.logs) {
          console.error(log);
        }
        process.exit(1);
      }
    } finally {
      await rm(stageDir, { recursive: true, force: true });
    }

    console.log(`[OK] Generated: ${outputBinary}`);
  }

  console.log("Cross-platform compilation completed successfully in ./dist");
}

await compileProject();
