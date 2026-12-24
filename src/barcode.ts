import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";
import { parseScannedCode, type ScannedCode } from "./core.ts";

// Serve the .wasm ourselves; the library's default is a CDN.
prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasmUrl : prefix + path) } });

const RETAIL_FORMATS = new Set(["EAN13", "EAN8", "UPCA", "UPCE", "DataBar", "DataBarExp"]);

export async function decodeBarcode(file: File): Promise<ScannedCode | null> {
  const symbols = await readBarcodes(file, {
    formats: ["EAN13", "EAN8", "UPCA", "UPCE", "QRCode", "DataMatrix", "DataBar", "DataBarExp"],
    tryHarder: true,
    maxNumberOfSymbols: 4,
  });
  const parsed = symbols
    .map((s) => ({ format: s.format, code: parseScannedCode(s.text) }))
    .filter((entry): entry is { format: typeof entry.format; code: ScannedCode } => entry.code !== null);
  if (!parsed.length) return null;
  const best =
    parsed.find((p) => RETAIL_FORMATS.has(p.format) && p.code.gtin) ??
    parsed.find((p) => p.code.gtin) ??
    parsed[0];
  return best.code;
}
