import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { detectNativeDependencies, type PackageJson } from "./native-deps";

interface Usage {
  readonly os: string;
  readonly cpu: string;
}

function parsePlatform(argv: readonly string[]): Usage | undefined {
  const platform = argv[2];
  const match = platform === undefined ? undefined : /^([a-z0-9]+)-([a-z0-9]+)$/.exec(platform);
  const os = match?.[1];
  const cpu = match?.[2];
  return os === undefined || cpu === undefined ? undefined : { os, cpu };
}

/** `name@version` specs of the optional dependencies declared in a package manifest. */
async function optionalDependencySpecs(manifestPath: string): Promise<string[]> {
  const pkg: PackageJson = JSON.parse(await readFile(manifestPath, "utf8"));
  return Object.entries(pkg.optionalDependencies ?? {}).map(
    ([name, version]) => `${name}@${version}`,
  );
}

/**
 * Platform packages declared by a native dependency (e.g. sharp declares
 * `@img/sharp-win32-x64`, which in turn declares `@img/sharp-libvips-win32-x64`).
 */
async function platformPackages(nativeDependency: string, platform: string): Promise<string[]> {
  const manifestPath = resolve("node_modules", nativeDependency, "package.json");
  const specs = await optionalDependencySpecs(manifestPath);
  return specs.filter((spec) => spec.slice(0, spec.lastIndexOf("@")).endsWith(`-${platform}`));
}

function packageName(spec: string): string {
  return spec.slice(0, spec.lastIndexOf("@"));
}

async function install(stagingDir: string, specs: readonly string[], usage: Usage): Promise<void> {
  console.log(`Installing: ${specs.join(", ")}`);
  const result = Bun.spawnSync({
    cmd: ["bun", "add", ...specs, "--os", usage.os, "--cpu", usage.cpu],
    cwd: stagingDir,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (!result.success) {
    console.error(`[ERROR] Failed to install ${usage.os}-${usage.cpu} natives.`);
    process.exit(1);
  }
}

async function fetchPlatformNatives(usage: Usage): Promise<void> {
  const pkg: PackageJson = await Bun.file("package.json").json();
  const platform = `${usage.os}-${usage.cpu}`;

  const specs = new Set<string>();
  for (const nativeDependency of detectNativeDependencies(pkg)) {
    for (const spec of await platformPackages(nativeDependency, platform)) {
      specs.add(spec);
    }
  }

  if (specs.size === 0) {
    console.log(`No native platform packages declared for ${platform}.`);
    return;
  }

  // Package managers skip binaries of other platforms, so they are installed in
  // an isolated directory with the target platform forced, then copied in.
  const stagingDir = await mkdtemp(join(tmpdir(), "to-ico-native-"));
  try {
    await Bun.write(
      join(stagingDir, "package.json"),
      JSON.stringify({ name: "native-staging", private: true }),
    );

    await install(stagingDir, [...specs], usage);

    // Second pass: platform packages ship their own native dependencies
    // (e.g. sharp's addon pulls libvips for the same platform).
    const transitive = new Set<string>();
    for (const spec of specs) {
      const manifest = join(stagingDir, "node_modules", packageName(spec), "package.json");
      for (const dependency of await optionalDependencySpecs(manifest)) {
        if (!specs.has(dependency)) {
          transitive.add(dependency);
        }
      }
    }
    if (transitive.size > 0) {
      await install(stagingDir, [...transitive], usage);
      for (const spec of transitive) {
        specs.add(spec);
      }
    }

    for (const spec of specs) {
      const name = packageName(spec);
      const destination = resolve("node_modules", name);
      await rm(destination, { recursive: true, force: true });
      await cp(join(stagingDir, "node_modules", name), destination, { recursive: true });
      console.log(`[OK] ${name} -> ${dirname(destination)}/`);
    }
  } finally {
    await rm(stagingDir, { recursive: true, force: true });
  }
}

const usage = parsePlatform(Bun.argv);
if (usage === undefined) {
  console.error("Usage: bun run scripts/fetch-native.ts <os>-<cpu>   e.g. win32-x64");
  process.exit(1);
}

await fetchPlatformNatives(usage);
