import { defineConfig } from 'vite';

// Three.js alone is about 550 kB; it loads in the background after the entry screen.
export default defineConfig({ build: { chunkSizeWarningLimit: 700 } });
