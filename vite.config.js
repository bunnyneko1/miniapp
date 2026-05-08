import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Use relative paths so the build works no matter what subfolder you put it in
  base: './',
  build: {
    outDir: 'dist',
    // Inline small assets to reduce HTTP requests in Telegram WebView
    assetsInlineLimit: 4096,
  },
});
