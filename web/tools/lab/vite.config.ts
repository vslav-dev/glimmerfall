import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig, type Plugin } from 'vite';
import base from '../../vite.config';

/**
 * The blast lab: a developer tool apart from the game, on the game's own code (`@/`), never in its build.
 * Live: `npm start`, then /tools/lab/. Built as a static page, for a Claude artifact: `npm run lab:build` → dist-lab/.
 */
export default mergeConfig(
  base,
  defineConfig({
    root: fileURLToPath(new URL('.', import.meta.url)),
    publicDir: false,
    plugins: [artifactPage()],
    build: {
      outDir: fileURLToPath(new URL('../../dist-lab', import.meta.url)),
      emptyOutDir: true,
      rolldownOptions: {
        // An artifact serves no .m4a; the same MPEG-4 audio named .mp4 decodes alike.
        output: {
          assetFileNames: (asset) =>
            asset.names[0]?.endsWith('.m4a') ? 'assets/[name]-[hash].mp4' : 'assets/[name]-[hash][extname]',
        },
      },
    },
  }),
);

/** The built page goes out as a Claude artifact, which wraps it in its own document: it keeps only what is inside. */
function artifactPage(): Plugin {
  return {
    name: 'artifact-page',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace(/<!doctype html>/i, '').replace(/<\/?(html|head|body)\b[^>]*>/gi, ''),
    },
  };
}
