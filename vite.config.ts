import { defineConfig } from 'vite';
import { pwa } from './build/pwa-plugin';
// Relative asset paths by default, so the same build runs at /sudoku/ or /play/sudoku/.
export default defineConfig({
  base: process.env.BASE_PATH || './',
  plugins: [pwa('sudoku')],
  server: { host: '127.0.0.1', port: 5431, strictPort: true },
  preview: { host: '127.0.0.1', port: 5432, strictPort: true },
});
