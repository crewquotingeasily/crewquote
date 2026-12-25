import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';

// jsPDF can optionally load these for HTML/SVG rendering. CrewQuote only draws text.
const stub = fileURLToPath(new URL('./src/empty.ts', import.meta.url));

// The Claude viewer refuses a page holding a literal U+FFFD; the Anthropic SDK has one inside a string.
const escapeOdd = {
  name: 'escape-ufffd',
  generateBundle(_: unknown, files: Record<string, { type: string; code?: string }>) { for (const f of Object.values(files)) if (f.code) f.code = f.code.replaceAll('\uFFFD', '\\uFFFD'); },
};

export default defineConfig({
  plugins: [react(), escapeOdd, viteSingleFile()],
  resolve: { alias: { html2canvas: stub, dompurify: stub, canvg: stub } },
  build: { minify: false, assetsInlineLimit: 100_000_000 },
});
