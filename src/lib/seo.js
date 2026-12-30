import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocale } from '@/lib/locale';
import { alternatePaths, findTranslatedRoute } from '@/lib/localizedRoutes';
import { absoluteUrl, defaultSeo, routeSeo, SITE_NAME } from '@/lib/seoConfig';

export { absoluteUrl, defaultSeo, routeSeo } from '@/lib/seoConfig';

const useHeadEffect = typeof document !== 'undefined' ? useLayoutEffect : useEffect;
const activeInstances = [];

// Reuse the static generator's first tag and discard stale duplicates.
function upsert(tag, key, value, content) {
  const [first, ...duplicates] = document.head.querySelectorAll(`${tag}[${key}="${value}"]`);
  for (const duplicate of duplicates) duplicate.remove();
  const element = first ?? document.createElement(tag);
  element.setAttribute(key, value);
  element.setAttribute(tag === 'link' ? 'href' : 'content', content);
  if (!first) document.head.append(element);
}

function applySeo({ locale, title, description, keywords, path, type, image, noindex }) {
  const url = absoluteUrl(path);
  const imageUrl = absoluteUrl(image);

  document.documentElement.lang = locale;
  document.title = title;
  for (const duplicate of document.head.querySelectorAll('title ~ title')) duplicate.remove();

  upsert('meta', 'name', 'description', description);
  upsert('meta', 'name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow');
  if (keywords) {
    upsert('meta', 'name', 'keywords', keywords);
  } else {
    for (const tag of document.head.querySelectorAll('meta[name="keywords"]')) tag.remove();
  }
  upsert('link', 'rel', 'canonical', url);
  upsert('link', 'rel', 'image_src', imageUrl);
  upsert('meta', 'property', 'og:site_name', SITE_NAME);
  upsert('meta', 'property', 'og:type', type);
  upsert('meta', 'name', 'twitter:card', 'summary_large_image');
  for (const [key, value] of Object.entries({ url, title, description, image: imageUrl })) {
    upsert('meta', 'property', `og:${key}`, value);
    upsert('meta', 'name', `twitter:${key}`, value);
  }

  for (const link of document.head.querySelectorAll('link[rel="alternate"][hreflang]')) link.remove();
  for (const [lang, route] of Object.entries(alternatePaths(path))) {
    const link = document.createElement('link');
    link.rel = 'alternate';
    link.setAttribute('hreflang', lang);
    link.href = absoluteUrl(route);
    document.head.append(link);
  }
}

export const Seo = (props) => {
  const locale = useLocale();
  const { noindex = false } = props;
  const pair = findTranslatedRoute(props.path ?? defaultSeo.path);
  const {
    title = defaultSeo.title,
    description = defaultSeo.description,
    keywords,
    path = defaultSeo.path,
    type = defaultSeo.type,
    image = defaultSeo.image,
  } = locale === 'de' && pair && !noindex ? routeSeo[pair.de] : props;

  // Keep mount order independent of prop changes on a covered route.
  const instance = useRef(null);
  useHeadEffect(() => {
    activeInstances.push(instance);
    return () => {
      const wasActive = activeInstances.at(-1) === instance;
      activeInstances.splice(activeInstances.indexOf(instance), 1);
      if (wasActive && activeInstances.length) applySeo(activeInstances.at(-1).current);
    };
  }, []);

  useHeadEffect(() => {
    instance.current = { locale, title, description, keywords, path, type, image, noindex };
    if (activeInstances.at(-1) === instance) applySeo(instance.current);
  }, [locale, title, description, keywords, path, type, image, noindex]);

  return null;
};
