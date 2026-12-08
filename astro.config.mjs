import { defineConfig } from 'astro/config';

const repository = process.env.GITHUB_REPOSITORY?.split('/')[1];

export default defineConfig({
  base: repository && !repository.endsWith('.github.io') ? '/' + repository : '/',
});

