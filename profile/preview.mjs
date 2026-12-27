// Local preview of README.md in light and dark at GitHub's README width.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);

createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  try {
    if (/^\/profile\/cards\/[\w-]+\.svg$/.test(pathname)) {
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
      return res.end(await readFile(new URL(`.${pathname}`, root)));
    }
    const readme = await readFile(new URL('README.md', root), 'utf8');
    const only = searchParams.get('theme');
    const sections = (only === 'light' || only === 'dark' ? [only] : ['light', 'dark']).map((theme) => {
      const body = readme.replace(/<picture>.*?<img src="([^"]+)-light\.svg"(.*?)><\/picture>/g, `<img src="/$1-${theme}.svg"$2>`);
      return `<section class="${theme}"><h2>${theme}</h2><div>${body}</div></section>`;
    });
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><title>Profile preview</title><style>
body{margin:0;font-family:sans-serif}section{padding:24px 16px}.light{background:#fff;color:#000}.dark{background:#0d1117;color:#fff}
div{max-width:846px;margin:auto}h2{max-width:846px;margin:0 auto 12px}img{max-width:100%}p{margin:0 0 12px}</style>${sections.join('')}`);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(4173, '127.0.0.1', () => console.log('Preview: http://localhost:4173'));
