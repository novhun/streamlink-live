import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {
    build: { rollupOptions: { input: { main: 'electron/main.ts' } } },
  },
  preload: {
    // A sandboxed preload script has to be CommonJS.
    build: {
      rollupOptions: {
        input: { preload: 'electron/preload.ts' },
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: '.',
    plugins: [react(), tailwindcss()],
    server: { host: 'localhost', port: 5173, strictPort: true },
    build: { rollupOptions: { input: 'index.html' } },
  },
});
