/**
 * Extensible map of packages with C++ bindings and the corresponding
 * node_modules folders that hold their platform-specific binaries.
 *
 * Those folders are staged per target (other platforms are dropped) and
 * embedded into the executable with `compile.assets`. Bun materialises the
 * embedded `.node` / `.so` / `.dll` files at runtime so `dlopen` can load them,
 * which keeps every target a single standalone binary.
 */
export const NATIVE_DEPENDENCY_MAP: Readonly<Record<string, readonly string[]>> =
  {
    sharp: ["@img"],
    "better-sqlite3": ["better-sqlite3", "bindings", "file-uri-to-path"],
    canvas: ["canvas"],
  };

export interface PackageJson {
  readonly name?: string;
  readonly main?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}

/** Native dependencies declared by the project (dependencies + optionalDependencies). */
export function detectNativeDependencies(pkg: PackageJson): string[] {
  const allDependencies = Object.keys({
    ...pkg.dependencies,
    ...pkg.optionalDependencies,
  });
  return allDependencies.filter((dep) => dep in NATIVE_DEPENDENCY_MAP);
}
