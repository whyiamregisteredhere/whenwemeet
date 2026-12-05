// Link previews for shared event links. Chat apps (WhatsApp, iMessage, Slack, Telegram,
// Facebook, X) do not run JavaScript, so without this every event link previews as a
// generic "whenwemeet.io". We serve the SPA's index.html with the event title written into
// the title/Open Graph/Twitter tags, and keep event pages out of search indexes.

const DEFAULT_IMAGE = '/marketing/create-desktop.png';

export function previewText(title) {
  const clean = String(title || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  const name = clean && clean !== 'Untitled event' ? clean : 'Find a time';
  return {
    title: `${name} · whenwemeet.io`,
    description: 'Tap the times that work for you. No signup, works on any phone.',
  };
}

export async function servePreview(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);
  const indexResponse = await env.ASSETS.fetch(new URL('/', url));
  if (!indexResponse.ok || typeof HTMLRewriter === 'undefined') return indexResponse;

  let title = '';
  try {
    const row = await env.DB.prepare('SELECT title FROM events WHERE slug = ?').bind(String(params.slug || '')).first();
    title = row?.title || '';
  } catch {
    // Preview is best effort; the app itself still loads.
  }
  const text = previewText(title);
  const image = new URL(DEFAULT_IMAGE, url).toString();
  const pageUrl = url.origin + url.pathname;

  const setContent = (value) => ({ element(el) { el.setAttribute('content', value); } });
  const response = new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(text.title); } })
    .on('meta[name="description"]', setContent(text.description))
    .on('meta[name="robots"]', setContent('noindex,nofollow,noarchive'))
    .on('meta[property="og:title"]', setContent(text.title))
    .on('meta[property="og:description"]', setContent(text.description))
    .on('meta[property="og:url"]', setContent(pageUrl))
    .on('meta[name="twitter:title"]', setContent(text.title))
    .on('meta[name="twitter:description"]', setContent(text.description))
    .on('meta[name="twitter:card"]', setContent('summary_large_image'))
    .on('link[rel="canonical"]', { element(el) { el.setAttribute('href', pageUrl); } })
    .on('meta[property="og:image"]', setContent(image))
    .on('meta[name="twitter:image"]', setContent(image))
    .transform(indexResponse);

  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('Cache-Control', 'no-store');
  // Only Telegram Web may frame the site (it runs the Mini App in an iframe); X-Frame-Options
  // cannot name an allowed origin, so frame-ancestors alone carries the rule.
  headers.set('Content-Security-Policy', "frame-ancestors 'self' https://web.telegram.org; base-uri 'self'; object-src 'none'; form-action 'self'");
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(response.body, { status: 200, headers });
}
