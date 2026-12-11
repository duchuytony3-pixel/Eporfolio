import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const photo = z.object({
  image: z.string().min(1),
  caption: z.string().nullish(),
  alt: z.string().nullish(),
});

const projects = defineCollection({
  loader: glob({ base: './src/content/projects', pattern: '*.md' }),
  schema: z.object({
    title: z.string(),
    order: z.number(),
    image: z.string().optional(),
    alt: z.string().optional(),
    gallery: z.array(photo).nullish(),
    sections: z.array(z.object({
      title: z.string().trim().min(1),
      description: z.string().nullish(),
      gallery: z.array(photo).nullish(),
    })).nullish(),
  }),
});

export const collections = { projects };

