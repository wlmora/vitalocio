import type { APIRoute } from 'astro';
import { siteConfig } from '../data/site';

export const prerender = true;

export const GET: APIRoute = ({ site }) => {
  const base = site ?? new URL(siteConfig.url);
  const body = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /ui-kit',
    'Disallow: /admin',
    'Disallow: /acceso',
    'Disallow: /403',
    'Disallow: /auth/',
    'Disallow: /mi-espacio',
    'Disallow: /api/portal',
    '',
    `Sitemap: ${new URL('sitemap-index.xml', base).href}`,
    '',
  ].join('\n');

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
