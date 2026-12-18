import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    chunkSizeWarningLimit: 1400,
    license: { fileName: "THIRD_PARTY_LICENSES.md" },
  },
});
