import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const projects = defineCollection({
  loader: glob({ base: './src/content/projects', pattern: '*.md' }),
  schema: z.object({
    title: z.string(),
    order: z.number(),
    image: z.string().optional(),
    alt: z.string().optional(),
  }),
});

export const collections = { projects };

