// @vitest-environment jsdom
import { StrictMode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import shell from '../../index.html?raw';
import { absoluteUrl, routeSeo, Seo } from './seo';

const one = (selector) => {
  const elements = document.head.querySelectorAll(selector);
  expect(elements, selector).toHaveLength(1);
  return elements[0];
};

const alternates = () => [...document.head.querySelectorAll('link[rel="alternate"][hreflang]')]
  .map((link) => [link.getAttribute('hreflang'), link.href]);

afterEach(() => {
  cleanup();
  document.head.replaceChildren();
  document.documentElement.removeAttribute('lang');
});

describe('Seo', () => {
  it('leaves metadata to the static generator during server rendering', () => {
    expect(renderToStaticMarkup(<Seo {...routeSeo['/contact']} />)).toBe('');
    expect(document.head.children).toHaveLength(0);
  });

  it('updates existing static tags in place and deduplicates all managed selectors', () => {
    const title = 'Research & development';
    const description = 'A "quoted" summary';
    const url = absoluteUrl('/project/demo');
    const image = absoluteUrl('/demo.png');
    const metadata = {
      description,
      robots: 'index, follow',
      keywords: 'demo, article',
      'og:site_name': 'Vivek Patel',
      'og:type': 'article',
      'og:url': url,
      'og:title': title,
      'og:description': description,
      'og:image': image,
      'twitter:card': 'summary_large_image',
      'twitter:url': url,
      'twitter:title': title,
      'twitter:description': description,
      'twitter:image': image,
    };
    const tags = Object.entries(metadata).map(([name, value]) => [
      `meta[${name.startsWith('og:') ? 'property' : 'name'}="${name}"]`, value,
    ]);
    tags.push(['link[rel="canonical"]', url], ['link[rel="image_src"]', image]);
    const staticHead = new DOMParser().parseFromString(shell, 'text/html').head;
    document.head.innerHTML = (staticHead.innerHTML + '<meta name="robots"><meta name="keywords">').repeat(2);
    const originals = tags.map(([selector]) => document.head.querySelector(selector));

    const { container } = render(
      <Seo title={title} description={description} path="/project/demo"
        image="/demo.png" type="article" keywords="demo, article" />,
    );

    expect(container.children).toHaveLength(0);
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe(title);
    expect(one('title').textContent).toBe(title);
    tags.forEach(([selector, value], index) => {
      const tag = one(selector);
      expect(tag).toBe(originals[index]);
      expect(tag.getAttribute(tag.localName === 'link' ? 'href' : 'content')).toBe(value);
    });
  });

  it('replaces only language alternates and clears all keywords on a noindex route', () => {
    document.head.innerHTML = '<link rel="alternate" type="application/rss+xml" href="/feed">';
    const { rerender } = render(<Seo {...routeSeo['/contact']} />);
    expect(one('meta[name="keywords"]').content).toBe(routeSeo['/contact'].keywords);
    expect(alternates()).toEqual([
      ['en', absoluteUrl('/contact')], ['de', absoluteUrl('/de/contact')], ['x-default', absoluteUrl('/contact')],
    ]);
    document.head.append(one('meta[name="keywords"]').cloneNode());
    rerender(<Seo title="Unavailable" path="/missing" keywords="" noindex />);
    expect(one('meta[name="robots"]').content).toBe('noindex, nofollow');
    expect(document.head.querySelectorAll('meta[name="keywords"]')).toHaveLength(0);
    expect(alternates()).toEqual([['en', absoluteUrl('/missing')], ['x-default', absoluteUrl('/missing')]]);
    expect(one('link[rel="alternate"]:not([hreflang])').getAttribute('href')).toBe('/feed');
  });

  it('maps English route props to German unless a fallback supplies noindex metadata', () => {
    const page = (props) => (
      <MemoryRouter initialEntries={['/de/contact/']}><Seo {...props} /></MemoryRouter>
    );
    const { rerender } = render(page(routeSeo['/contact']));
    const german = routeSeo['/de/contact'];
    expect(document.documentElement.lang).toBe('de');
    expect(document.title).toBe(german.title);
    expect(one('meta[name="description"]').content).toBe(german.description);
    expect(one('link[rel="canonical"]').href).toBe(absoluteUrl('/de/contact'));
    expect(document.head.querySelector('meta[name="keywords"]')).toBeNull();
    rerender(page({ title: 'Fehler', path: '/de/contact', noindex: true }));
    expect(document.title).toBe('Fehler');
    expect(one('meta[name="robots"]').content).toBe('noindex, nofollow');
  });

  it('keeps the overlay active across underlying updates and restores the latest route on unmount', () => {
    const route = render(<StrictMode><Seo {...routeSeo['/']} /></StrictMode>);
    const overlay = render(
      <StrictMode>
        <MemoryRouter initialEntries={['/de/']}><Seo title="Fehler" path="/de" noindex /></MemoryRouter>
      </StrictMode>,
    );
    route.rerender(<StrictMode><Seo {...routeSeo['/contact']} /></StrictMode>);
    expect(document.title).toBe('Fehler');
    expect(document.documentElement.lang).toBe('de');
    expect(one('meta[name="robots"]').content).toBe('noindex, nofollow');
    overlay.unmount();
    expect(document.title).toBe(routeSeo['/contact'].title);
    expect(document.documentElement.lang).toBe('en');
    expect(one('meta[name="robots"]').content).toBe('index, follow');
    expect(one('link[rel="canonical"]').href).toBe(absoluteUrl('/contact'));
  });
});
