import path from 'path';

// ponytail: no usamos segmentación (solo stack view + W/L/Pan/Zoom/scroll/cine),
// así que el módulo wasm de polySeg (que requiere un plugin extra de Vite) se
// stubea en vez de agregar esa dependencia. Quitar el stub si algún día se
// necesitan herramientas de segmentación.
export default {
  base: './',
  resolve: {
    alias: {
      '@icr/polyseg-wasm': path.resolve(__dirname, 'src/stubs/polyseg-empty.js'),
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
}
