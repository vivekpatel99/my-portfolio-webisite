// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { localeFromPath } from '../src/lib/localizedRoutes.js';
import { absoluteUrl, routeSeo } from '../src/lib/seoConfig.js';
import { buildExpectedRoutes, getTitle } from '../tests/qa/qa-seo-check.js';
import { getMeta } from '../tests/qa/qa-seo-location-audit.js';

describe('SEO route expectations', () => {
  it('covers every configured route with its canonical URL and leading title', () => {
    const routes = buildExpectedRoutes();
    expect(routes.map(({ path }) => path)).toEqual(Object.keys(routeSeo));
    expect(routes.map(({ path }) => path)).toEqual(expect.arrayContaining(['/', '/case-studies', '/de', '/de/case-studies']));
    for (const { path, canonical, title } of routes) {
      expect(canonical).toBe(absoluteUrl(path));
      expect(routeSeo[path].title).toMatch(title);
    }
  });

  it('includes a future route and treats its title as literal text', () => {
    const [route] = buildExpectedRoutes({ '/design': { title: 'C++ (Design) | Vivek Patel' } });
    expect(route).toMatchObject({ path: '/design', canonical: 'https://www.vivekapatel.com/design/' });
    expect('C++ (Design) | Vivek Patel').toMatch(route.title);
    expect('C Design | Vivek Patel').not.toMatch(route.title);
  });

  it('only excludes German routes from production checks', () => {
    expect(localeFromPath('/design')).not.toBe('de');
    expect(localeFromPath('/de')).toBe('de');
    expect(localeFromPath('/de/contact')).toBe('de');
  });
});

describe('SEO metadata extraction', () => {
  it('decodes HTML entities in titles and metadata', () => {
    expect(getTitle('<title>Research &amp; Development + AI</title>')).toBe('Research & Development + AI');
    expect(getMeta('<meta property="og:title" content="Research &amp; Development + AI">', 'og:title'))
      .toBe('Research & Development + AI');
    expect(getMeta('<meta name="description" content="Vivek&#39;s &quot;AI&quot;">', 'description')).toBe('Vivek\'s "AI"');
  });

  it('reads up to the matching quote delimiter', () => {
    expect(getMeta('<meta name="description" content="Vivek\'s work" />', 'description')).toBe("Vivek's work");
    expect(getMeta("<meta name='description' content='An \"AI\" engineer' />", 'description')).toBe('An "AI" engineer');
  });

  it('reports missing titles and metadata', () => {
    expect(getTitle('')).toBeNull();
    expect(getMeta('', 'description')).toBeNull();
  });
});
