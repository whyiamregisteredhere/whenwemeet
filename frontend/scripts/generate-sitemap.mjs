import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SITE_ORIGIN = 'https://whenwemeet.io';
const LASTMOD = new Date().toISOString().slice(0, 10);

const ROUTES = [
  { path: '/', changefreq: 'daily', priority: '1.0' },
  { path: '/why-whenwemeet', changefreq: 'monthly', priority: '0.8' },
  { path: '/alternatives/when2meet', changefreq: 'weekly', priority: '0.7' },
  { path: '/alternatives/doodle', changefreq: 'weekly', priority: '0.7' },
  { path: '/guides/timezone', changefreq: 'weekly', priority: '0.7' },
  { path: '/guides/availability-poll', changefreq: 'weekly', priority: '0.7' }
];

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...ROUTES.map(
    (route) => [
      '  <url>',
      `    <loc>${SITE_ORIGIN}${route.path}</loc>`,
      `    <lastmod>${LASTMOD}</lastmod>`,
      `    <changefreq>${route.changefreq}</changefreq>`,
      `    <priority>${route.priority}</priority>`,
      '  </url>'
    ].join('\n')
  ),
  '</urlset>',
  ''
].join('\n');

const outputPath = resolve(process.cwd(), 'public', 'sitemap.xml');
writeFileSync(outputPath, xml, 'utf8');
process.stdout.write(`Updated sitemap at ${outputPath}\n`);
