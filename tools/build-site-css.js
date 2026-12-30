import tailwindcss from '@tailwindcss/vite';
import { build } from 'vite';

// Compile the real stylesheet for standalone previews and CSS assertions
// without running the publication plugins or writing to dist.
export async function buildSiteCss() {
  const { output } = await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [tailwindcss()],
    build: {
      write: false,
      cssMinify: false,
      rolldownOptions: { input: 'src/index.css' },
    },
  });
  return output.find((file) => file.fileName.endsWith('.css')).source;
}
