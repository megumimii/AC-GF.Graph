import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { piBridgePlugin } from './server/piBridgePlugin';

export default defineConfig({
  plugins: [react(), piBridgePlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: false,
  },
});
