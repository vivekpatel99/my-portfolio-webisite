/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { toast } from '@/components/ui/use-toast';
import { caseStudies } from '@/data/caseStudies';
import Project from './Project';

vi.mock('@/data/caseStudies', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getCaseStudyBySlug: (slug) => {
      if (slug === 'ongoing-prototype') {
        return {
          id: 'ongoing-prototype',
          slug: 'ongoing-prototype',
          title: 'Ongoing prototype',
          summary: 'Still being built.',
          projectStatus: 'ongoing',
          sections: [
            { key: 'problem', heading: 'The problem', nodes: [] },
            { key: 'built', heading: 'What I built', nodes: [] },
            { key: 'outcome', heading: 'The outcome', nodes: [] },
          ],
        };
      }
      return actual.getCaseStudyBySlug(slug);
    },
  };
});

vi.mock('@/components/ui/use-toast', () => ({
  toast: vi.fn(),
}));

vi.mock('react-helmet', () => ({
  Helmet: ({ children }) => <>{children}</>,
}));

vi.mock('@/components/SectionAnimator', () => ({
  default: ({ children }) => <div>{children}</div>,
}));

vi.mock('framer-motion', () => {
  const motion = new Proxy(
    {},
    {
      get: (_, tag) =>
        function MotionComponent({ children, ...props }) {
          return React.createElement(String(tag), props, children);
        },
    },
  );
  return { motion };
});

const LocationSearch = () => {
  const location = useLocation();
  return <pre>{location.search || '(empty)'}</pre>;
};

const renderProject = (entry) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/project/:projectId" element={<><Project /><LocationSearch /></>} />
      </Routes>
    </MemoryRouter>,
  );

describe('Project unknown slugs', () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('keeps an unknown slug on a 404 page without a redirect toast', () => {
    renderProject('/project/nonexistent-slug');
    expect(screen.getByRole('heading', { name: 'Page Not Found' })).toBeTruthy();
    expect(toast).not.toHaveBeenCalled();
  });

  it('treats an uppercase valid slug as unknown', () => {
    const slug = caseStudies[0]?.slug ?? 'unpublished-case-study';
    renderProject(`/project/${slug.toUpperCase()}`);
    expect(screen.getByRole('heading', { name: 'Page Not Found' })).toBeTruthy();
  });
});

describe('Project other-work routes', () => {
  beforeEach(() => {
    cleanup();
  });

  it.each([
    'ai-project-planning-assistant',
    'python-ci-workflow-automation',
  ])('still renders %s instead of a 404', (slug) => {
    const project = caseStudies.find((story) => story.slug === slug);
    if (!project) return;

    renderProject(`/project/${slug}`);
    expect(screen.getByRole('heading', { name: project.title })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Page Not Found' })).toBeNull();
  });
});

describe('Project collection return link', () => {
  beforeEach(() => {
    cleanup();
    window.sessionStorage.clear();
  });

  it('keeps the default collection entry for direct article visits', () => {
    const project = caseStudies[0];
    if (!project) return;

    window.sessionStorage.setItem('case-studies-browsing', JSON.stringify({ loadedCount: 18, scrollY: 900 }));
    renderProject(`/project/${project.slug}`);
    expect(screen.getByRole('link', { name: '← View case studies' }).getAttribute('href')).toBe('/case-studies/');
    expect(screen.queryByText('In progress', { exact: true })).toBeNull();
  });

  it('returns an ongoing story to the in-progress list without resuming the completed collection', async () => {
    window.sessionStorage.setItem('case-studies-browsing', JSON.stringify({ loadedCount: 12, scrollY: 900 }));
    renderProject({ pathname: '/project/ongoing-prototype', state: { fromCollection: true } });
    const back = screen.getByRole('link', { name: '← View case studies' });
    expect(back.getAttribute('href')).toBe('/case-studies/#in-progress');
    expect(back.getAttribute('href')).not.toContain('resume');
    expect(screen.getByText('In progress', { exact: true })).toBeTruthy();
    expect(document.querySelector('time')).toBeNull();

    cleanup();
    renderProject('/project/ongoing-prototype?from=collection');
    expect(screen.getByRole('link', { name: '← View case studies' }).getAttribute('href')).toBe('/case-studies/#in-progress');
    await waitFor(() => expect(screen.getByText('(empty)')).toBeTruthy());
    expect(screen.getByRole('link', { name: '← View case studies' }).getAttribute('href')).toBe('/case-studies/#in-progress');
  });

  it('resumes the collection when history state marks a collection origin', () => {
    const project = caseStudies[0];
    if (!project) return;

    renderProject({ pathname: `/project/${project.slug}`, state: { fromCollection: true } });
    expect(screen.getByRole('link', { name: '← View case studies' }).getAttribute('href')).toBe('/case-studies/?resume=1');
  });

  it('shows a German collection return link from the original English article route', async () => {
    const project = caseStudies[0];
    if (!project) {
      // The withdrawal fixture deliberately publishes no articles.
      renderProject('/project/unpublished-case-study/?from=collection&lang=de');
      expect(screen.getByRole('heading', { name: 'Page Not Found' })).toBeTruthy();
      expect(screen.queryByRole('link', { name: 'Fallstudien auf Deutsch' })).toBeNull();
      return;
    }

    renderProject(`/project/${project.slug}/?from=collection&lang=de&source=test`);

    expect(screen.getByRole('heading', { name: project.title })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Fallstudien auf Deutsch' }).getAttribute('href'))
      .toBe('/de/case-studies/?resume=1');
    await waitFor(() => expect(screen.getByText('?lang=de&source=test')).toBeTruthy());
    expect(screen.getByRole('link', { name: 'Fallstudien auf Deutsch' }).getAttribute('href'))
      .toBe('/de/case-studies/?resume=1');
  });

  it('consumes the collection query into history state and cleans the URL', async () => {
    const project = caseStudies[0];
    if (!project) return;

    renderProject(`/project/${project.slug}?from=collection`);
    expect(screen.getByRole('link', { name: '← View case studies' }).getAttribute('href')).toBe('/case-studies/?resume=1');
    await waitFor(() => expect(screen.getByText('(empty)')).toBeTruthy());
    expect(screen.getByRole('link', { name: '← View case studies' }).getAttribute('href')).toBe('/case-studies/?resume=1');
  });
});
