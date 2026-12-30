/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { toast } from '@/components/ui/use-toast';
import { caseStudies, getCaseStudyBySlug } from '@/data/caseStudies';
import { stagedCaseStudyPublication } from '../../publication/staged-case-study-publication.js';
import Project from './Project';

// Publication fixtures may publish no completed story, so the routes below always have one to render.
const { FIXTURE_COMPLETED_STORY } = vi.hoisted(() => ({
  FIXTURE_COMPLETED_STORY: {
    id: 'fixture-completed-story',
    slug: 'fixture-completed-story',
    title: 'Fixture completed story',
    summary: 'A completed story used when none is published.',
    projectStatus: 'completed',
    completedAt: '2026-08',
    sections: [
      { key: 'problem', heading: 'The problem', nodes: [] },
      { key: 'built', heading: 'What I built', nodes: [] },
      { key: 'outcome', heading: 'The outcome', nodes: [] },
    ],
  },
}));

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
      return actual.getCaseStudyBySlug(slug)
        ?? (slug === FIXTURE_COMPLETED_STORY.slug ? FIXTURE_COMPLETED_STORY : undefined);
    },
  };
});

vi.mock('@/components/ui/use-toast', () => ({
  toast: vi.fn(),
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

const DestinationProbe = () => {
  const location = useLocation();
  return (
    <div>
      <output data-testid="dest-url">{`${location.pathname}${location.search}${location.hash}`}</output>
      <output data-testid="dest-state">{JSON.stringify(location.state)}</output>
    </div>
  );
};

const renderProject = (entry) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/project/:projectId" element={<><Project /><LocationSearch /></>} />
        <Route path="/case-studies" element={<DestinationProbe />} />
        <Route path="/de/case-studies" element={<DestinationProbe />} />
      </Routes>
    </MemoryRouter>,
  );

const project = caseStudies.find((story) => story.projectStatus === 'completed') ?? FIXTURE_COMPLETED_STORY;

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
    expect(getCaseStudyBySlug(project.slug)).toBeDefined();
    renderProject(`/project/${project.slug.toUpperCase()}`);
    expect(screen.getByRole('heading', { name: 'Page Not Found' })).toBeTruthy();
  });
});

describe('Project other-work routes', () => {
  beforeEach(() => {
    cleanup();
  });

  // Publication fixtures stage other stories, so expect only the slugs this checkout publishes.
  const otherWorkSlugs = ['ai-project-planning-assistant', 'python-ci-workflow-automation']
    .filter((slug) => stagedCaseStudyPublication.records.some((record) => record.slug === slug && record.status === 'published'));

  it.skipIf(otherWorkSlugs.length === 0)('still renders published other work instead of a 404', () => {
    otherWorkSlugs.forEach((slug) => {
      const story = getCaseStudyBySlug(slug);
      expect(story, slug).toBeDefined();

      renderProject(`/project/${slug}`);
      expect(screen.getByRole('heading', { level: 1, name: story.title })).toBeTruthy();
      expect(screen.queryByRole('heading', { name: 'Page Not Found' })).toBeNull();
      cleanup();
    });
  });
});

describe('Project collection return link', () => {
  beforeEach(() => {
    cleanup();
    window.sessionStorage.clear();
  });

  it('keeps the default collection entry for direct article visits', () => {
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
    renderProject({ pathname: `/project/${project.slug}`, state: { fromCollection: true } });
    expect(screen.getByRole('link', { name: '← View case studies' }).getAttribute('href')).toBe('/case-studies/?resume=1');
  });

  it('shows a German collection return link from the original English article route', async () => {
    renderProject(`/project/${project.slug}/?from=collection&lang=de&source=test`);

    expect(screen.getByRole('heading', { name: project.title })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Fallstudien auf Deutsch' }).getAttribute('href'))
      .toBe('/de/case-studies/?resume=1');
    await waitFor(() => expect(screen.getByText('?lang=de&source=test')).toBeTruthy());
    expect(screen.getByRole('link', { name: 'Fallstudien auf Deutsch' }).getAttribute('href'))
      .toBe('/de/case-studies/?resume=1');
  });

  it('consumes the collection query into history state and cleans the URL', async () => {
    renderProject(`/project/${project.slug}?from=collection`);
    expect(screen.getByRole('link', { name: '← View case studies' }).getAttribute('href')).toBe('/case-studies/?resume=1');
    await waitFor(() => expect(screen.getByText('(empty)')).toBeTruthy());
    expect(screen.getByRole('link', { name: '← View case studies' }).getAttribute('href')).toBe('/case-studies/?resume=1');
  });

  it('passes returnFocusSlug only on the EN return link for EN collection origin', async () => {
    const user = userEvent.setup();
    renderProject({ pathname: `/project/${project.slug}/`, state: { fromCollection: true } });
    await user.click(screen.getByRole('link', { name: '← View case studies' }));
    expect(screen.getByTestId('dest-url').textContent).toBe('/case-studies/?resume=1');
    expect(JSON.parse(screen.getByTestId('dest-state').textContent)).toEqual({ returnFocusSlug: project.slug });

    cleanup();
    renderProject({ pathname: `/project/${project.slug}/`, state: { fromCollection: true } });
    await user.click(screen.getByRole('link', { name: 'Fallstudien auf Deutsch' }));
    expect(screen.getByTestId('dest-url').textContent).toBe('/de/case-studies/');
    expect(screen.getByTestId('dest-state').textContent).toBe('null');
  });

  it('passes returnFocusSlug only on the DE return link for DE collection origin', async () => {
    const user = userEvent.setup();
    renderProject(`/project/${project.slug}/?from=collection&lang=de`);
    await waitFor(() => expect(screen.getByText('?lang=de')).toBeTruthy());
    await user.click(screen.getByRole('link', { name: 'Fallstudien auf Deutsch' }));
    expect(screen.getByTestId('dest-url').textContent).toBe('/de/case-studies/?resume=1');
    expect(JSON.parse(screen.getByTestId('dest-state').textContent)).toEqual({ returnFocusSlug: project.slug });

    cleanup();
    renderProject(`/project/${project.slug}/?from=collection&lang=de`);
    await waitFor(() => expect(screen.getByText('?lang=de')).toBeTruthy());
    await user.click(screen.getByRole('link', { name: '← View case studies' }));
    expect(screen.getByTestId('dest-url').textContent).toBe('/case-studies/');
    expect(screen.getByTestId('dest-state').textContent).toBe('null');
  });

  it('omits returnFocusSlug for direct visits and ongoing prototypes', async () => {
    const user = userEvent.setup();
    renderProject(`/project/${project.slug}/`);
    await user.click(screen.getByRole('link', { name: '← View case studies' }));
    expect(screen.getByTestId('dest-url').textContent).toBe('/case-studies/');
    expect(screen.getByTestId('dest-state').textContent).toBe('null');

    cleanup();
    renderProject({ pathname: '/project/ongoing-prototype/', state: { fromCollection: true } });
    await user.click(screen.getByRole('link', { name: '← View case studies' }));
    expect(screen.getByTestId('dest-url').textContent).toBe('/case-studies/#in-progress');
    expect(screen.getByTestId('dest-state').textContent).toBe('null');

    cleanup();
    renderProject({ pathname: '/project/ongoing-prototype/', search: '?lang=de', state: { fromCollection: true } });
    await user.click(screen.getByRole('link', { name: 'Fallstudien auf Deutsch' }));
    expect(screen.getByTestId('dest-url').textContent).toBe('/de/case-studies/?resume=1');
    expect(screen.getByTestId('dest-state').textContent).toBe('null');
  });
});
