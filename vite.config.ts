import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';

// jsPDF can optionally load these for HTML/SVG rendering. CrewQuote only draws text.
const stub = fileURLToPath(new URL('./src/empty.ts', import.meta.url));

export default defineConfig({
  plugins: [react(), viteSingleFile()],
  resolve: { alias: { html2canvas: stub, dompurify: stub, canvg: stub } },
  build: { minify: false, assetsInlineLimit: 100_000_000 },
});
