# ts-arsenal

> Arsenal de scripts y CLIs útiles escritos en **TypeScript**, construidos con **Bun**.

Colección de herramientas de línea de comandos organizadas por categorías. Cada
herramienta es un mini-proyecto autocontenido con TypeScript estricto, CLI
interactiva (`cac` + `@clack/prompts`) y compilación a binarios nativos
standalone para **Linux (x64)** y **Windows (x64)**.

## Categorías

| Categoría | Descripción | Herramientas |
| :--- | :--- | :--- |
| [`images/`](./images) | Procesamiento y conversión de imágenes | [`to-ico`](./images/to-ico): cualquier imagen → `.ico` multi-resolución |
| [`text/`](./text) | Transformación y análisis de texto | — |
| [`files/`](./files) | Gestión y conversión de archivos | — |
| [`web/`](./web) | Utilidades para desarrollo web | — |
| [`dev/`](./dev) | Productividad y herramientas para devs | — |

## Estructura estándar de cada herramienta

```text
<categoria>/<herramienta>/
├── src/
│   ├── index.ts          # Entry point (shebang + comandos cac)
│   └── commands/         # Lógica de negocio modular (opcional)
├── scripts/
│   └── compile.ts        # Compilación cruzada genérica (Linux + Windows)
├── package.json          # Metadatos, dependencias y scripts
└── tsconfig.json         # TypeScript estricto (zero escape hatches)
```

## Uso

```bash
# Ejecutar una herramienta en desarrollo
cd images/to-ico
bun install
bun run dev -- ./logo.png

# Verificación de tipos estricta
bun run typecheck

# Compilar binarios nativos (dist/linux-x64 y dist/win32-x64)
bun run fetch-native win32-x64
bun run compile
```

## Estándares del proyecto

- **Bun-first**: runtime, gestor de paquetes, tests y compilación (`bun build --compile`).
- **TypeScript estricto**: prohibidos `any`, `unknown` sin cerrar, `as`, `!`,
  `@ts-ignore` / `@ts-expect-error`. Fronteras externas validadas en runtime.
- **Imports de Node** siempre con prefijo `node:` (`node:fs/promises`, `node:path`).
- **CLI estándar**: `cac` para parsing (imports estáticos, compatible con
  compilación) + `@clack/prompts` para UI interactiva (spinners, selects, text).
- **Dependencias nativas** (`.node`, p. ej. `sharp`) se empotran en el binario
  y se resuelven en runtime con un hook soportado por Bun (ver `scripts/compile.ts`).

## Compilación cruzada

El script `scripts/compile.ts` de cada herramienta es genérico: lee
`package.json`, detecta dependencias nativas registradas en
`NATIVE_DEPENDENCY_MAP` (`scripts/native-deps.ts`) y genera un binario
standalone para `linux-x64` y `win32-x64`. Los binarios nativos de cada
plataforma se **empotran** en el ejecutable (`compile.assets`), que queda así
en un solo archivo, sin `node_modules` adyacente.

```bash
bun run fetch-native win32-x64   # instala los nativos de Windows (opciónales de otra plataforma)
bun run compile
```

> Verificado con Bun 1.4.4: en ejecutables compilados, los paquetes marcados
> como `external` **no** se resuelven desde un `node_modules` hermano, por lo que
> la estrategia es empotrer los nativos. Los detalles están en
> [`images/to-ico/README.md`](./images/to-ico/README.md).
