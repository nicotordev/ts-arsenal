import "node:module";

declare module "node:module" {
  namespace Module {
    /**
     * CommonJS resolver hook. Not part of the public `@types/node` surface, but
     * Bun officially supports overriding it (Node.js compatibility docs).
     */
    function _resolveFilename(
      request: string,
      parent: Module,
      isMain?: boolean,
      options?: { paths?: string[] | null },
    ): string;
  }
}
