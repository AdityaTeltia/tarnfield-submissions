import type { NextConfig } from 'next';

const config: NextConfig = {
  serverExternalPackages: ['pdfjs-dist', 'exceljs'],
  // pdf.js loads its worker by path at run time, so the bundler cannot see it.
  outputFileTracingIncludes: { '/**': ['./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', './samples/**'] },
};
export default config;
