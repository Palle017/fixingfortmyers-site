import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

const SITE = 'https://fixingfortmyers.com';
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BANNED = /shop|mobile|pickup|by appointment|24\/7/i;
const clean = (v, max) => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= max && !/[\u0000-\u001f]/.test(v);
const safeJSON = v => JSON.stringify(v, null, 2).replaceAll('<', '\\u003c');

export function renderDraft(template, draft) {
  if (!draft || typeof draft.slug !== 'string' || draft.slug.length > 80 || !SLUG.test(draft.slug) || draft.slug === 'index' ||
      !clean(draft.title, 43) || !clean(draft.description, 160) || BANNED.test(draft.title + ' ' + draft.description) ||
      typeof draft.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) ||
      !Number.isFinite(Date.parse(draft.date)) || new Date(draft.date).toISOString().slice(0, 10) !== draft.date ||
      !Array.isArray(draft.body) || !draft.body.length || !draft.body.every(p => clean(p, 2500)) ||
      draft.body.join('\n').length > 8000) throw new Error('Invalid blog draft; see blog/README.md.');

  const dom = new JSDOM(template);
  const d = dom.window.document;
  const fullTitle = draft.title + ' | Perfect Timing';
  const url = SITE + '/blog/' + draft.slug;
  d.title = fullTitle;
  for (const name of ['description', 'twitter:description']) d.querySelector('meta[name="' + name + '"]').content = draft.description;
  d.querySelector('meta[name="twitter:title"]').content = fullTitle;
  for (const [prop, val] of [['og:title', fullTitle], ['og:description', draft.description], ['og:url', url]]) {
    d.querySelector('meta[property="' + prop + '"]').content = val;
  }
  d.querySelector('link[rel="canonical"]').href = url;
  d.querySelector('h1').textContent = draft.title;
  d.querySelector('.guide-lead').textContent = draft.description;
  const time = d.querySelector('time');
  time.dateTime = draft.date;
  time.textContent = new Intl.DateTimeFormat('en-US', {dateStyle:'long', timeZone:'UTC'}).format(new Date(draft.date));
  const article = d.querySelector('article.blog-post');
  for (const n of article.childNodes) if (n.nodeType === 8) n.remove();
  const placeholder = article.querySelector('.guide-library > p');
  for (const body of draft.body) {
    const p = d.createElement('p');
    p.textContent = body;
    placeholder.before(p);
  }
  placeholder.remove();
  for (const script of d.querySelectorAll('script[type="application/ld+json"]')) {
    const data = JSON.parse(script.textContent);
    for (const n of data['@graph'] || [data]) {
      if (n['@type'] === 'Article') {
        Object.assign(n, {'@id':url+'#article',headline:fullTitle,description:draft.description,mainEntityOfPage:url,datePublished:draft.date,dateModified:draft.date});
      }
      if (n['@type'] === 'BreadcrumbList') {
        const last = n.itemListElement.at(-1);
        last.name = draft.title;
        last.item = url;
      }
    }
    script.textContent = safeJSON(data);
  }
  // This is an offline preview, not the public page or a deploy artifact.
  d.querySelectorAll('script:not([type="application/ld+json"])').forEach(n => n.remove());
  d.querySelectorAll('a').forEach(n => n.removeAttribute('href'));
  d.querySelectorAll('link[rel="preconnect"],link[rel="dns-prefetch"]').forEach(n=>n.remove());
  return dom.serialize();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('Usage: node tools/blog-draft.mjs PRIVATE_DRAFT.json');
  const template = await fs.readFile(new URL('../blog/_template.html', import.meta.url), 'utf8');
  const draft = JSON.parse(await fs.readFile(process.argv[2], 'utf8'));
  process.stdout.write(renderDraft(template, draft));
}
