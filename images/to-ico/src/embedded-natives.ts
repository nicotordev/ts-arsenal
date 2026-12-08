import nodeModule from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Virtual root used by `bun build --compile` executables (`/$bunfs/root`).
 * Native assets embedded with `compile.assets` land directly under it, with the
 * `node_modules/` prefix stripped (e.g. `node_modules/@img` -> `/$bunfs/root/@img`).
 */
const COMPILED_ROOT_PREFIX = "/$bunfs";

/** Scope of the packages that hold sharp's native code. */
const NATIVE_SCOPE = "@img";

const NATIVE_ADDON_EXTENSION = ".node";
const SHARED_LIBRARY_PATTERN = /\.(so(\..*)?|dylib|dll)$/;

interface EmbeddedPackageJson {
  readonly exports?: string | Readonly<Record<string, string>>;
}

const preloadedPackages = new Set<string>();

export function isCompiledExecutable(): boolean {
  return import.meta.dir.startsWith(COMPILED_ROOT_PREFIX);
}

function listFiles(directoryPath: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directoryPath, { withFileTypes: true })) {
    const entryPath = join(directoryPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFiles(entryPath));
    } else {
      files.push(entryPath);
    }
  }
  return files;
}

function depth(filePath: string): number {
  return filePath.split("/").length;
}

/**
 * Loads the shared libraries embedded for a package (e.g. libvips and glib)
 * into the process, deepest dependencies first. Embedded binaries are
 * materialised outside the package tree, so the addon cannot locate its
 * libraries through its rpath: they must already be resident when it loads.
 */
function preloadSharedLibraries(packageDir: string): void {
  const libraries = listFiles(packageDir)
    .filter((filePath) => SHARED_LIBRARY_PATTERN.test(filePath))
    .sort((left, right) => depth(right) - depth(left));

  for (const library of libraries) {
    try {
      // Non N-API libraries report a missing `napi_register_module_v1` symbol
      // after the OS has already mapped them, which is all that is needed here.
      process.dlopen({ exports: {} }, library);
    } catch (error) {
      if (process.env.TO_ICO_DEBUG !== undefined) {
        console.error(`[native] preload ${library}: ${String(error).split("\n")[0]}`);
      }
    }
  }
}

/** Whether `subpath` (e.g. `./sharp.node`) is declared by the package `exports` map. */
function isExportedSubpath(packageDir: string, subpath: string): boolean {
  try {
    const pkg: EmbeddedPackageJson = JSON.parse(
      readFileSync(join(packageDir, "package.json"), "utf8"),
    );
    const exportsMap = pkg.exports;
    return (
      typeof exportsMap === "object" &&
      exportsMap !== null &&
      exportsMap[subpath] !== undefined
    );
  } catch {
    return false;
  }
}

/**
 * Maps a bare specifier such as `@img/sharp-linux-x64/sharp.node` to the native
 * addon embedded for that package. Returns `undefined` when the specifier is
 * out of scope or the package embeds no addon.
 */
function resolveEmbeddedNative(request: string): string | undefined {
  const segments = request.split("/");
  const scope = segments[0];
  const packageName = segments[1];
  if (scope !== NATIVE_SCOPE || packageName === undefined) {
    return undefined;
  }

  const packageDir = join(import.meta.dir, NATIVE_SCOPE, packageName);
  const subpath = segments.length > 2 ? `./${segments.slice(2).join("/")}` : ".";

  // The JS entry of the package cannot be evaluated from the embedded virtual
  // filesystem, so the request is resolved straight to the addon binary.
  if (!isExportedSubpath(packageDir, subpath)) {
    return undefined;
  }

  const addon = listFiles(packageDir).find((filePath) =>
    filePath.endsWith(NATIVE_ADDON_EXTENSION),
  );
  if (addon === undefined) {
    return undefined;
  }

  // Shared libraries of the whole native scope (e.g. @img/sharp-libvips-*)
  // are preloaded once, right before the first addon is loaded.
  if (preloadedPackages.size === 0) {
    preloadSharedLibraries(join(import.meta.dir, NATIVE_SCOPE));
    preloadedPackages.add(packageName);
  }
  return addon;
}

/**
 * Makes embedded native addons resolvable inside a compiled executable.
 *
 * Packages like sharp locate their `.node` addon at runtime through
 * `createRequire(import.meta.url)("@img/sharp-<platform>/sharp.node")`.
 * Embedded assets are not reachable through regular `node_modules` lookup, so
 * the CommonJS resolver is overridden (a hook Bun explicitly supports) to point
 * those specifiers at the embedded addons. No-op outside compiled executables.
 */
export function installEmbeddedNativeResolver(): void {
  if (!isCompiledExecutable()) {
    return;
  }

  const originalResolveFilename = nodeModule._resolveFilename;
  nodeModule._resolveFilename = (request, parent, isMain, options) => {
    const embedded = resolveEmbeddedNative(request);
    return embedded ?? originalResolveFilename.call(nodeModule, request, parent, isMain, options);
  };
}

installEmbeddedNativeResolver();
