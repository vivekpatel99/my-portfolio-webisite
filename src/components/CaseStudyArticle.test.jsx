/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import React from 'react';
import { clickAllowsNavigation } from '@/test/clickAllowsNavigation';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import CaseStudyArticle from './CaseStudyArticle.js';

const story = { slug: 'synthetic-story', title: 'Synthetic story', summary: 'Synthetic summary', sections: [] };
const Location = () => {
  const location = useLocation();
  return (
    <>
      <output data-testid="location">{location.pathname}{location.search}{location.hash}</output>
      <output data-testid="location-state">{JSON.stringify(location.state)}</output>
    </>
  );
};

afterEach(cleanup);

describe('case study internal navigation', () => {
  const articleLinks = [
    ['← View case studies', '/case-studies/?resume=1'],
    ['Fallstudien auf Deutsch', '/de/case-studies/'],
    ['Back to home', '/'],
    ['Discuss a similar project', '/contact/'],
  ];

  it.each(articleLinks)('routes an ordinary %s click in the current document', (name, href) => {
    render(<MemoryRouter initialEntries={['/project/synthetic-story/']}>
      <CaseStudyArticle story={story} backHref="/case-studies/?resume=1" /><Location />
    </MemoryRouter>);
    const link = screen.getByRole('link', { name, exact: true });
    expect(link.getAttribute('href')).toBe(href);
    fireEvent.click(link);
    expect(screen.getByTestId('location').textContent).toBe(href);
  });

  it.each(articleLinks)('leaves modified and middle %s clicks to the browser', (name) => {
    render(<MemoryRouter initialEntries={['/project/synthetic-story/']}>
      <CaseStudyArticle story={story} /><Location />
    </MemoryRouter>);
    for (const options of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      const link = screen.getByRole('link', { name, exact: true });
      expect(clickAllowsNavigation(link, options)).toBe(true);
      expect(screen.getByTestId('location').textContent).toBe('/project/synthetic-story/');
    }
  });

  it('keeps standalone article rendering usable without a router', () => {
    const markup = renderToStaticMarkup(
      <CaseStudyArticle
        story={story}
        backState={{ returnFocusSlug: story.slug }}
        germanCollectionState={{ returnFocusSlug: story.slug }}
      />,
    );
    for (const href of ['/#portfolio', '/de/case-studies/', '/', '/contact/']) expect(markup).toContain(`href="${href}"`);
    expect(markup).toContain('lang="de" hrefLang="de">Fallstudien auf Deutsch</a>');
    expect(markup).toContain('Discuss a similar project');
    expect(markup).not.toContain('In progress');
    expect(markup).not.toContain('state=');
  });

  it('forwards optional return state to collection links inside a router', () => {
    render(
      <MemoryRouter initialEntries={['/project/synthetic-story/']}>
        <CaseStudyArticle
          story={story}
          backHref="/case-studies/?resume=1"
          backState={{ returnFocusSlug: 'synthetic-story' }}
          germanCollectionHref="/de/case-studies/?resume=1"
          germanCollectionState={{ returnFocusSlug: 'synthetic-story-de' }}
        />
        <Location />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('link', { name: '← View case studies', exact: true }));
    expect(screen.getByTestId('location').textContent).toBe('/case-studies/?resume=1');
    expect(JSON.parse(screen.getByTestId('location-state').textContent)).toEqual({ returnFocusSlug: 'synthetic-story' });

    fireEvent.click(screen.getByRole('link', { name: 'Fallstudien auf Deutsch', exact: true }));
    expect(screen.getByTestId('location').textContent).toBe('/de/case-studies/?resume=1');
    expect(JSON.parse(screen.getByTestId('location-state').textContent)).toEqual({ returnFocusSlug: 'synthetic-story-de' });
  });

  it('shows In progress for an ongoing story and hides any completion time', () => {
    const { container } = render(<MemoryRouter initialEntries={['/project/synthetic-story/']}>
      <CaseStudyArticle story={{ ...story, projectStatus: 'ongoing', completedAt: '2026-08' }} />
    </MemoryRouter>);
    const heading = screen.getByRole('heading', { level: 1, name: story.title });
    const status = screen.getByText('In progress', { exact: true });
    const summary = screen.getByText(story.summary);
    expect(status.tagName).toBe('P');
    expect(heading.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(status.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector('time')).toBeNull();
    expect(container.textContent).not.toMatch(/2026|Aug|August|Completed/);
  });

  it('does not show In progress for a completed story or a story with no status', () => {
    const { container, unmount } = render(<MemoryRouter>
      <CaseStudyArticle story={{ ...story, projectStatus: 'completed', completedAt: '2025-04' }} />
    </MemoryRouter>);
    expect(screen.queryByText('In progress', { exact: true })).toBeNull();
    expect(container.querySelector('time')).toBeNull();
    unmount();
    render(<MemoryRouter><CaseStudyArticle story={story} /></MemoryRouter>);
    expect(screen.queryByText('In progress', { exact: true })).toBeNull();
  });
});

describe('case study article image pruning and styling', () => {
  const imageNode = (src) => ({ type: 'image', src, alt: `Alt for ${src}` });

  it('prunes nested orphaned headings and adjacent image-only paragraphs while preserving inline spacing and required section headings', () => {
    const articleStory = {
      ...story,
      sections: [
        {
          key: 'problem',
          heading: 'The problem',
          nodes: [
            { type: 'heading', level: 3, children: [{ type: 'text', value: 'Orphaned outer heading' }] },
            { type: 'heading', level: 4, children: [{ type: 'text', value: 'Orphaned inner heading' }] },
            {
              type: 'paragraph',
              children: [imageNode('/first.png'), { type: 'text', value: '\n' }, imageNode('/second.png')],
            },
            {
              type: 'paragraph',
              children: [imageNode('/third.png'), { type: 'break' }, imageNode('/fourth.png')],
            },
            { type: 'heading', level: 3, children: [{ type: 'text', value: 'Kept outer heading' }] },
            { type: 'heading', level: 4, children: [{ type: 'text', value: 'Kept inner heading' }] },
            {
              type: 'paragraph',
              children: [
                { type: 'strong', children: [{ type: 'text', value: 'Alpha' }] },
                { type: 'text', value: ' ' },
                { type: 'code', value: 'beta' },
              ],
            },
          ],
        },
        {
          key: 'outcome',
          heading: 'The outcome',
          nodes: [
            { type: 'heading', level: 3, children: [{ type: 'text', value: 'Trailing outer heading' }] },
            { type: 'heading', level: 4, children: [{ type: 'text', value: 'Trailing inner heading' }] },
            { type: 'paragraph', children: [imageNode('/fifth.png')] },
          ],
        },
      ],
    };

    const { container } = render(<MemoryRouter><CaseStudyArticle story={articleStory} /></MemoryRouter>);

    expect(screen.getByRole('heading', { level: 2, name: 'The problem' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'The outcome' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Orphaned outer heading' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Orphaned inner heading' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Trailing outer heading' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Trailing inner heading' })).toBeNull();
    expect(screen.getByRole('heading', { level: 3, name: 'Kept outer heading' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 4, name: 'Kept inner heading' })).toBeTruthy();

    const sectionParagraphs = [...container.querySelectorAll('.case-study-sections p')];
    expect(sectionParagraphs).toHaveLength(1);
    expect(sectionParagraphs[0].textContent).toBe('Alpha beta');
  });

  it('prunes orphaned headings recursively inside blockquotes and list items', () => {
    const articleStory = {
      ...story,
      sections: [
        {
          key: 'built',
          heading: 'What I built',
          nodes: [
            { type: 'heading', level: 3, children: [{ type: 'text', value: 'Heading before empty quote' }] },
            {
              type: 'blockquote',
              children: [
                { type: 'heading', level: 4, children: [{ type: 'text', value: 'Quote outer orphan' }] },
                { type: 'heading', level: 5, children: [{ type: 'text', value: 'Quote inner orphan' }] },
                { type: 'paragraph', children: [imageNode('/quote-only.png')] },
              ],
            },
            { type: 'heading', level: 3, children: [{ type: 'text', value: 'Retained quote section' }] },
            {
              type: 'blockquote',
              children: [
                { type: 'paragraph', children: [{ type: 'text', value: 'Kept quote copy.' }] },
                { type: 'heading', level: 4, children: [{ type: 'text', value: 'Trailing quote orphan' }] },
                { type: 'paragraph', children: [imageNode('/quote-trailing.png')] },
              ],
            },
            {
              type: 'list',
              ordered: false,
              items: [
                {
                  type: 'listItem',
                  children: [
                    { type: 'heading', level: 4, children: [{ type: 'text', value: 'List item image-only orphan' }] },
                    { type: 'paragraph', children: [imageNode('/list-only.png')] },
                  ],
                },
                {
                  type: 'listItem',
                  children: [
                    { type: 'paragraph', children: [{ type: 'text', value: 'Kept list copy.' }] },
                    { type: 'heading', level: 4, children: [{ type: 'text', value: 'Trailing list orphan' }] },
                    { type: 'paragraph', children: [imageNode('/list-trailing.png')] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const { container } = render(<MemoryRouter><CaseStudyArticle story={articleStory} /></MemoryRouter>);

    expect(screen.queryByRole('heading', { name: 'Heading before empty quote' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Quote outer orphan' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Quote inner orphan' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Trailing quote orphan' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'List item image-only orphan' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Trailing list orphan' })).toBeNull();
    expect(container.querySelectorAll('.case-study-sections blockquote')).toHaveLength(1);
    expect(screen.getByText('Kept quote copy.')).toBeTruthy();
    expect(container.querySelectorAll('.case-study-sections li')).toHaveLength(1);
    expect(screen.getByText('Kept list copy.')).toBeTruthy();
  });

  it('excludes .related-work-link from article prose link hover and focus-visible rules', () => {
    const css = readFileSync('src/components/CaseStudyArticle.css', 'utf8');
    expect(css).toContain('.case-study-article a:not(.detection-action):not(.detection-text-action):not(.related-work-link):hover');
    expect(css).toContain('.case-study-article a:not(.detection-action):not(.detection-text-action):not(.related-work-link):focus-visible');
  });
});
