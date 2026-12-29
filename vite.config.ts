import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(() => {
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [
          react(),
          tailwindcss(),
      ],
      resolve: {
        alias: [
          { find: '@', replacement: path.resolve(__dirname, '.') },
          // Use the modular browser-compatible entry so ZIP and PDF share pako.
          { find: /^jszip$/, replacement: path.resolve(__dirname, 'node_modules/jszip/lib/index.js') },
          // The prebuilt SVGO browser bundle embeds its own versions of CSS dependencies.
          { find: /^svgo\/browser$/, replacement: path.resolve(__dirname, 'node_modules/svgo/lib/svgo.js') },
        ]
      },
      build: {
        chunkSizeWarningLimit: 650,
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (!id.includes('node_modules')) return;
              if (id.includes('/react/') || id.includes('/react-dom/') || id.includes('/scheduler/')) {
                return 'vendor-react';
              }
              if (id.includes('/three/')) {
                return 'vendor-three';
              }
              if (id.includes('/katex')) {
                return 'vendor-markdown';
              }
              if (id.includes('/pdf-lib')) {
                return 'vendor-documents';
              }
              if (id.includes('/sql-formatter/')) return 'vendor-sql';
              if (id.includes('/fast-xml-parser/')) return 'vendor-xml';
              if (id.includes('/papaparse/')) return 'vendor-csv';
              if (id.includes('/js-yaml/')) return 'vendor-yaml';
            },
          },
        },
      }
    };
});
