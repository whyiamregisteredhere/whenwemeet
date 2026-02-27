import { useEffect } from 'react';

const SITE_ORIGIN = 'https://whenwemeet.io';

type MetadataInput = {
  title: string;
  description: string;
  path: string;
  image?: string;
  type?: 'website' | 'article';
  robots?: string;
};

function upsertMetaByName(name: string, content: string) {
  let node = document.head.querySelector(`meta[name="${name}"]`);
  if (!node) {
    node = document.createElement('meta');
    node.setAttribute('name', name);
    document.head.appendChild(node);
  }
  node.setAttribute('content', content);
}

function upsertMetaByProperty(property: string, content: string) {
  let node = document.head.querySelector(`meta[property="${property}"]`);
  if (!node) {
    node = document.createElement('meta');
    node.setAttribute('property', property);
    document.head.appendChild(node);
  }
  node.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  let node = document.head.querySelector('link[rel="canonical"]');
  if (!node) {
    node = document.createElement('link');
    node.setAttribute('rel', 'canonical');
    document.head.appendChild(node);
  }
  node.setAttribute('href', href);
}

export function usePageMetadata(input: MetadataInput) {
  const canonicalUrl = `${SITE_ORIGIN}${input.path.startsWith('/') ? input.path : `/${input.path}`}`;
  const imageUrl = input.image ? `${SITE_ORIGIN}${input.image.startsWith('/') ? input.image : `/${input.image}`}` : null;

  useEffect(() => {
    document.title = input.title;
    upsertMetaByName('description', input.description);
    upsertMetaByName('robots', input.robots || 'index,follow');
    upsertMetaByName('twitter:card', 'summary_large_image');
    upsertMetaByName('twitter:title', input.title);
    upsertMetaByName('twitter:description', input.description);
    upsertMetaByProperty('og:title', input.title);
    upsertMetaByProperty('og:description', input.description);
    upsertMetaByProperty('og:type', input.type || 'website');
    upsertMetaByProperty('og:url', canonicalUrl);
    if (imageUrl) {
      upsertMetaByProperty('og:image', imageUrl);
      upsertMetaByName('twitter:image', imageUrl);
    }
    upsertCanonical(canonicalUrl);
  }, [canonicalUrl, imageUrl, input.description, input.robots, input.title, input.type]);
}
