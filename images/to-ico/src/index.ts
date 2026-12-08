#!/usr/bin/env bun
// Must be imported before "sharp": installs the resolver for embedded native addons.
import "./embedded-natives";
import { cac } from "cac";
import * as p from "@clack/prompts";
import sharp from "sharp";
import pngToIco from "png-to-ico";
import { access, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import pkg from "../package.json";

interface ProcessOptions {
  readonly output?: string;
  readonly sizes: string;
  readonly force: boolean;
}

const MAX_ICO_SIZE = 256;

/**
 * Parses a comma-separated list of sizes (e.g. "16,32,48") into validated
 * integers within the .ico format range. Returns `undefined` when the input is
 * malformed or empty.
 */
function parseSizes(raw: string): number[] | undefined {
  const tokens = raw
    .split(",")
    .map((token) => token.trim())
    .filter((token) => token.length > 0);

  const sizes: number[] = [];
  for (const token of tokens) {
    const value = Number(token);
    if (!Number.isInteger(value) || value < 1 || value > MAX_ICO_SIZE) {
      return undefined;
    }
    sizes.push(value);
  }
  return sizes.length > 0 ? sizes : undefined;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

/** Default output path: same directory and base name as the input, with .ico. */
function defaultOutputPath(inputPath: string): string {
  const extension = extname(inputPath);
  const name =
    extension.length > 0 ? basename(inputPath, extension) : basename(inputPath);
  return join(dirname(inputPath), `${name}.ico`);
}

/**
 * Converts any image supported by sharp into a multi-resolution .ico buffer:
 * one transparent-padded PNG per size, wrapped by png-to-ico.
 */
async function imageToIco(
  inputPath: string,
  sizes: readonly number[],
): Promise<Buffer> {
  const pngBuffers = await Promise.all(
    sizes.map((size) =>
      sharp(inputPath)
        .resize(size, size, {
          fit: "contain",
          background: { r: 0, g: 0, b: 0, alpha: 0 },
        })
        .png()
        .toBuffer(),
    ),
  );
  return pngToIco(pngBuffers);
}

const cli = cac(pkg.name);

cli
  .command("[input]", "Convert an image into a multi-resolution .ico file")
  .option("-o, --output <path>", "Path of the generated .ico file")
  .option("-s, --sizes <sizes>", "Comma-separated list of icon sizes", {
    default: "16,32,48,64,128,256",
  })
  .option("-f, --force", "Overwrite an existing output file", {
    default: false,
  })
  .action(async (input: string | undefined, options: ProcessOptions) => {
    p.intro(`${pkg.name} v${pkg.version}`);

    const resolvedInput =
      input ??
      (await p.text({
        message: "Which image do you want to convert?",
        placeholder: "./logo.png",
        validate: (value) => {
          if (!value || value.trim().length === 0) {
            return "You must enter a valid path.";
          }
          return undefined;
        },
      }));

    if (p.isCancel(resolvedInput)) {
      p.cancel("Operation canceled by the user.");
      process.exit(0);
    }

    const inputPath = resolve(resolvedInput.trim());

    const sizes = parseSizes(options.sizes);
    if (sizes === undefined) {
      p.log.error(
        `Invalid --sizes value: "${options.sizes}". Use integers between 1 and ${MAX_ICO_SIZE}, e.g. "16,32,48".`,
      );
      process.exit(1);
    }

    const outputPath = resolve(options.output ?? defaultOutputPath(inputPath));

    if (!(await fileExists(inputPath))) {
      p.log.error(`Input file not found: ${inputPath}`);
      process.exit(1);
    }

    if (!options.force && (await fileExists(outputPath))) {
      p.log.error(
        `Output file already exists: ${outputPath} (use --force to overwrite)`,
      );
      process.exit(1);
    }

    const spinner = p.spinner();
    spinner.start(
      `Converting ${basename(inputPath)} to ${basename(outputPath)} (${sizes.join(", ")})...`,
    );

    try {
      const icoBuffer = await imageToIco(inputPath, sizes);
      await writeFile(outputPath, icoBuffer);
      spinner.stop("Conversion completed successfully.");
      p.outro(`Generated ${outputPath} (${icoBuffer.length} bytes).`);
    } catch (error) {
      spinner.stop("Conversion failed.");
      p.log.error(
        error instanceof Error ? error.message : "Unknown error during conversion.",
      );
      process.exit(1);
    }
  });

cli.help();
cli.version(pkg.version);
cli.parse();
