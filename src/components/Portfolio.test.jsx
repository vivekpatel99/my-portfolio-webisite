/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { collectionCaseStudies, featuredCaseStudies } from '@/data/caseStudies';
import Portfolio from './Portfolio';

describe('Portfolio', () => {
  it('links portfolio cards to internal case studies', () => {
    const { container } = render(
      <MemoryRouter>
        <Portfolio />
      </MemoryRouter>,
    );

    expect(screen.queryAllByRole('link', { name: /Read case study:/i })).toHaveLength(featuredCaseStudies.length);
    expect(screen.getByRole('link', { name: `View all case studies (${collectionCaseStudies.length})` }).getAttribute('href')).toBe('/case-studies/');

    const featuredSlugs = featuredCaseStudies.map((story) => story.slug);
    ['ai-project-planning-assistant', 'python-ci-workflow-automation'].forEach((slug) => {
      expect(featuredSlugs).not.toContain(slug);
      expect(container.querySelector(`a[href^="/project/${slug}"]`)).toBeNull();
    });
    collectionCaseStudies.filter((story) => !featuredSlugs.includes(story.slug)).forEach((story) => {
      expect(container.querySelector(`a[href^="/project/${story.slug}/"]`), story.slug).toBeNull();
      expect(screen.queryByRole('heading', { name: story.cardTitle || story.title }), story.slug).toBeNull();
    });

    featuredCaseStudies.forEach((caseStudy) => {
      const links = screen.getAllByRole('link', {
        name: `Read case study: ${caseStudy.cardTitle || caseStudy.title}`,
      });
      const cardLink = links.find((link) => link.getAttribute('href') === `/project/${caseStudy.slug}/`);
      expect(cardLink).toBeDefined();
      expect(cardLink.contains(screen.getByRole('heading', { name: caseStudy.cardTitle || caseStudy.title }))).toBe(true);
      if (caseStudy.image) expect(cardLink.contains(screen.getByAltText(caseStudy.image.alt))).toBe(true);
    });

  });

  describe('Detection Card design (Option A)', () => {
    it('keeps Featured Case Studies as the semantic section heading with purple emphasis', () => {
      const { container } = render(
        <MemoryRouter>
          <Portfolio />
        </MemoryRouter>,
      );

      const heading = within(container).getByRole('heading', { level: 2, name: 'FEATURED CASE STUDIES' });
      expect(heading.closest('section').id).toBe('portfolio');
      expect(within(heading).getByText('CASE STUDIES').className).toContain('text-[#8B5CF6]');
    });
  });
});
