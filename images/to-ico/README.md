# to-ico

CLI que convierte **cualquier imagen soportada por sharp** (PNG, JPG, WebP, SVG,
AVIF, TIFF, GIF…) en un archivo `.ico` **multi-resolución**.

Combina [`sharp`](https://sharp.pixelplumbing.com/) (decodifica y redimensiona a
PNG con padding transparente) con [`png-to-ico`](https://github.com/steambap/png-to-ico)
(ensambla los PNG en el contenedor ICO).

## Uso

```bash
bun install
bun run dev -- logo.png                 # -> logo.ico (16,32,48,64,128,256)
bun run dev -- logo.webp -o favicon.ico -s 16,32,48
bun run dev --                          # modo interactivo (pide la ruta)
```

| Opción | Descripción |
| :--- | :--- |
| `[input]` | Imagen de entrada. Si se omite, se pregunta de forma interactiva. |
| `-o, --output <path>` | Ruta del `.ico`. Por defecto, junto a la entrada con extensión `.ico`. |
| `-s, --sizes <sizes>` | Tamaños separados por comas (1–256). Por defecto `16,32,48,64,128,256`. |
| `-f, --force` | Sobrescribe el archivo de salida si ya existe. |
| `TO_ICO_DEBUG=1` | Muestra errores de carga de librerías nativas (solo binarios compilados). |

## Compilación a binario nativo

```bash
bun run typecheck
bun run fetch-native win32-x64   # nativos de Windows (Bun omite otras plataformas)
bun run compile                  # -> dist/linux-x64/to-ico y dist/win32-x64/to-ico.exe
```

El resultado es un **único ejecutable standalone por plataforma** (sin
`node_modules` adyacente): `scripts/compile.ts` empotra los binarios nativos de
`sharp`/libvips de cada objetivo mediante `compile.assets`.

### Cómo se cargan los nativos embebidos

Los ejecutables de `bun build --compile` no resuelven `node_modules` desde disco
ni evalúan JS embebido como CommonJS. Por eso:

1. `src/embedded-natives.ts` (importado **antes** que `sharp`) sobrescribe
   `module._resolveFilename` — un hook que Bun soporta oficialmente — para que
   `require("@img/sharp-<plataforma>/sharp.node")` apunte al addon `.node` embebido.
2. Antes de cargar el addon precarga con `process.dlopen` las librerías
   compartidas embebidas (libvips), ya que Bun las materializa fuera de su árbol
   y el addon no las encuentra por `rpath`.
3. Fuera de un ejecutable compilado (`bun run dev`) el módulo no hace nada.

Si añades otra dependencia nativa, registra en `scripts/native-deps.ts` las
carpetas de `node_modules` que contienen sus binarios.

> El binario `win32-x64` se genera correctamente pero no se ha ejecutado en
> Windows desde este entorno.
