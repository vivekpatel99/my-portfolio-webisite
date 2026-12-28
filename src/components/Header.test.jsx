/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigationType } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Header from './Header';
import Footer from './Footer';

vi.mock('framer-motion', () => {
  const motion = new Proxy(
    {},
    {
      get: (_, tag) =>
        React.forwardRef(function MotionComponent({ children, ...props }, ref) {
          return React.createElement(String(tag), { ref, ...props }, children);
        }),
    },
  );

  return { AnimatePresence: ({ children }) => <>{children}</>, motion };
});

describe('Header', () => {
  afterEach(cleanup);

  beforeEach(() => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  it.each([
    ['/case-studies/', 'Case Studies', 'page'],
    ['/#services', 'Services', 'location'],
    ['/#about', 'About', 'location'],
    ['/#testimonials', 'Testimonials', 'location'],
    ['/', null, null],
    ['/contact/#about', null, null],
  ])('exposes the current destination in the bar and drawer at %s', async (path, selectedName, current) => {
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={[path]}><Header /></MemoryRouter>);
    const barLinks = within(screen.getByRole('navigation')).getAllByRole('link');
    expect(barLinks).toHaveLength(4);
    barLinks.forEach((link) => {
      expect(link.getAttribute('aria-current')).toBe(link.textContent === selectedName ? current : null);
    });

    await user.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));
    const drawerLinks = within(within(screen.getByRole('dialog')).getByRole('navigation')).getAllByRole('link');
    expect(drawerLinks).toHaveLength(4);
    drawerLinks.forEach((link) => {
      expect(link.getAttribute('aria-current')).toBe(link.textContent === selectedName ? current : null);
    });
  });

  it('updates hash selection after navigation and closes the drawer on the next selected destination', async () => {
    const user = userEvent.setup();
    const LocationProbe = () => {
      const location = useLocation();
      return <output data-testid="location">{`${location.pathname}${location.hash}`}</output>;
    };
    render(<MemoryRouter initialEntries={['/case-studies/']}><Header /><LocationProbe /></MemoryRouter>);
    const bar = within(screen.getByRole('navigation'));
    await user.click(bar.getByRole('link', { name: 'About' }));
    expect(screen.getByTestId('location').textContent).toBe('/#about');
    expect(bar.getByRole('link', { name: 'About' }).getAttribute('aria-current')).toBe('location');
    expect(bar.getByRole('link', { name: 'Case Studies' }).hasAttribute('aria-current')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));
    const drawer = within(screen.getByRole('dialog'));
    await user.click(drawer.getByRole('link', { name: 'Services' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('location').textContent).toBe('/#services');
    expect(bar.getByRole('link', { name: 'Services' }).getAttribute('aria-current')).toBe('location');
    expect(bar.getByRole('link', { name: 'About' }).hasAttribute('aria-current')).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Toggle navigation menu' }));
  });

  it('closes the mobile menu at the desktop breakpoint and restores focus to a visible control', async () => {
    const user = userEvent.setup();
    const desktopListeners = new Set();
    const desktopQuery = {
      matches: false,
      media: '(min-width: 768px)',
      addEventListener: vi.fn((event, listener) => {
        if (event === 'change') desktopListeners.add(listener);
      }),
      removeEventListener: vi.fn((event, listener) => {
        if (event === 'change') desktopListeners.delete(listener);
      }),
    };
    window.matchMedia = vi.fn((query) => (
      query === desktopQuery.media ? desktopQuery : { matches: false }
    ));

    render(
      <MemoryRouter>
        <Header />
        <main id="main-content"><button type="button">Main action</button></main>
        <footer id="site-footer"><a href="/privacy">Privacy</a></footer>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));
    expect(screen.getByRole('dialog', { name: 'Navigation menu' })).toBeTruthy();
    expect(document.getElementById('main-content').hasAttribute('inert')).toBe(true);

    await act(async () => {
      desktopQuery.matches = true;
      desktopListeners.forEach((listener) => listener({ matches: true, media: desktopQuery.media }));
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Navigation menu' })).toBeNull();
    });
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Request Estimate' }));
    expect(document.getElementById('main-content').hasAttribute('inert')).toBe(false);
    expect(document.getElementById('site-footer').hasAttribute('inert')).toBe(false);
  });

  it('isolates the site footer without adding modal attributes to a nested content footer', async () => {
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <Header />
        <main id="main-content">
          <article><footer data-testid="content-footer">Attribution</footer></article>
        </main>
        <footer id="site-footer" data-testid="site-footer">Site links</footer>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));

    const contentFooter = screen.getByTestId('content-footer');
    const siteFooter = screen.getByTestId('site-footer');
    expect(contentFooter.hasAttribute('inert')).toBe(false);
    expect(contentFooter.hasAttribute('aria-hidden')).toBe(false);
    expect(siteFooter.hasAttribute('inert')).toBe(true);
    expect(siteFooter.getAttribute('aria-hidden')).toBe('true');
  });

  it('closes at the desktop breakpoint, restores background state and desktop focus', async () => {
    const user = userEvent.setup();
    const desktopQuery = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    window.matchMedia = vi.fn().mockReturnValue(desktopQuery);
    render(
      <MemoryRouter>
        <a href="#main-content">Skip to content</a>
        <Header />
        <main id="main-content"><article><footer>Article footer</footer></article></main>
        <Footer />
      </MemoryRouter>,
    );
    const main = document.getElementById('main-content');
    const siteFooter = document.getElementById('site-footer');
    siteFooter.setAttribute('aria-hidden', 'false');
    await user.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));
    expect(main.hasAttribute('inert')).toBe(true);
    expect(siteFooter.hasAttribute('inert')).toBe(true);
    expect(desktopQuery.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    const onChange = desktopQuery.addEventListener.mock.calls[0][1];
    act(() => {
      desktopQuery.matches = true;
      onChange({ matches: true });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(main.hasAttribute('inert')).toBe(false);
    expect(siteFooter.hasAttribute('inert')).toBe(false);
    expect(siteFooter.getAttribute('aria-hidden')).toBe('false');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Request Estimate' }));
    expect(desktopQuery.removeEventListener).toHaveBeenCalledWith('change', onChange);
    act(() => { desktopQuery.matches = false; });
    await user.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Toggle navigation menu' }));
  });

  it('scrolls when clicking a nav link for the current hash', async () => {
    const user = userEvent.setup();
    const target = document.createElement('section');
    target.id = 'services';
    document.body.appendChild(target);

    render(
      <MemoryRouter initialEntries={['/#services']}>
        <Header />
      </MemoryRouter>,
    );

    await user.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Services' }));

    expect(target.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' });
    await waitFor(() => expect(document.activeElement).toBe(target));
    target.remove();
  });

  it.each([
    ['Cmd-click', { metaKey: true }],
    ['Ctrl-click', { ctrlKey: true }],
    ['middle-click', { button: 1 }],
  ])('leaves %s on header links to the browser for a new tab', (_, modifiers) => {
    const LocationProbe = () => {
      const location = useLocation();
      return <output data-testid="location">{`${location.pathname}${location.hash}`}</output>;
    };

    render(
      <MemoryRouter initialEntries={['/contact/']}>
        <Header />
        <LocationProbe />
      </MemoryRouter>,
    );

    const nav = within(screen.getByRole('navigation'));
    const links = [
      nav.getByRole('link', { name: 'Services' }),
      nav.getByRole('link', { name: 'Case Studies' }),
      screen.getAllByRole('link', { name: 'Vivek Patel home' })[0],
    ];
    links.forEach((link) => {
      expect(fireEvent.click(link, modifiers)).toBe(true);
    });
    expect(screen.getByTestId('location').textContent).toBe('/contact/');
  });

  it('navigates to the case studies collection from the header', async () => {
    const user = userEvent.setup();
    const LocationProbe = () => {
      const location = useLocation();
      return <output data-testid="location">{location.pathname}</output>;
    };

    render(
      <MemoryRouter initialEntries={['/']}>
        <Header />
        <LocationProbe />
      </MemoryRouter>,
    );

    const link = within(screen.getByRole('navigation')).getByRole('link', { name: 'Case Studies' });
    expect(link.getAttribute('href')).toBe('/case-studies/');
    expect(link.hasAttribute('aria-current')).toBe(false);
    await user.click(link);

    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/case-studies/'));
    expect(link.getAttribute('aria-current')).toBe('page');
  });

  it.each([
    ['Cmd-click', { metaKey: true }],
    ['Ctrl-click', { ctrlKey: true }],
    ['middle-click', { button: 1 }],
  ])('preserves the source drawer for %s and restores it on plain estimate navigation', (_, modifiers) => {
    const LocationProbe = () => <output data-testid="location">{useLocation().pathname}</output>;
    render(
      <MemoryRouter>
        <Header />
        <main id="main-content">Content</main>
        <footer id="site-footer">Footer</footer>
        <LocationProbe />
      </MemoryRouter>,
    );
    const desktopLink = screen.getByRole('link', { name: 'Request Estimate', exact: true });
    expect(desktopLink.getAttribute('href')).toBe('/contact/');
    expect(fireEvent.click(desktopLink, modifiers)).toBe(true);
    expect(screen.getByTestId('location').textContent).toBe('/');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));
    const drawerLink = within(screen.getByRole('dialog')).getByRole('link', { name: 'Request a Project Estimate' });
    expect(drawerLink.getAttribute('href')).toBe('/contact/');
    expect(fireEvent.click(drawerLink, modifiers)).toBe(true);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe('/');
    expect(document.getElementById('main-content').hasAttribute('inert')).toBe(true);
    expect(fireEvent.click(drawerLink)).toBe(false);
    expect(screen.getByTestId('location').textContent).toBe('/contact/');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.getElementById('main-content').hasAttribute('inert')).toBe(false);
    expect(document.getElementById('site-footer').hasAttribute('inert')).toBe(false);
  });

  it('pushes a history entry when either logo is clicked on the home route, and closes the drawer', () => {
    const LocationProbe = () => <output data-testid="navigation">{`${useNavigationType()} ${useLocation().key}`}</output>;
    render(<MemoryRouter initialEntries={['/']}><Header /><LocationProbe /></MemoryRouter>);
    const navigation = () => screen.getByTestId('navigation').textContent;

    fireEvent.click(screen.getByRole('link', { name: 'Vivek Patel home' }));
    const barNavigation = navigation();
    expect(barNavigation).toMatch(/^PUSH /);

    fireEvent.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));
    const drawerLogo = within(screen.getByRole('dialog')).getByRole('link', { name: 'Vivek Patel home' });
    expect(fireEvent.click(drawerLogo, { ctrlKey: true })).toBe(true);
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.click(drawerLogo);
    expect(navigation()).toMatch(/^PUSH /);
    expect(navigation()).not.toBe(barNavigation);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Toggle navigation menu' }));
  });

  it('shows the logo instead of a VP text mark', () => {
    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    );

    const home = screen.getAllByRole('link', { name: 'Vivek Patel home' })[0];
    expect(home.querySelector('img')?.getAttribute('src')).toBe('/assets/logos/mylogo-60-c6065baa4d50.webp');
    expect(home.querySelector('img')?.getAttribute('alt')).toBe('');
    expect(screen.queryByText(/NAV ·/i)).toBeNull();
  });

  it('provides an optional native navigation disclosure without activating the JavaScript drawer', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <MemoryRouter initialEntries={['/legal/']}>
        <Header staticNavigation />
        <main id="main-content">Policy</main>
      </MemoryRouter>,
    );
    const details = container.querySelector('details');
    const summary = details.querySelector('summary');
    expect(summary.getAttribute('aria-label')).toBe('Toggle navigation menu');
    expect(summary.hasAttribute('disabled')).toBe(false);
    expect(details.open).toBe(false);
    await user.click(summary);
    expect(details.open).toBe(true);
    const navigation = within(details).getByRole('navigation', { name: 'Navigation menu' });
    expect(within(navigation).getAllByRole('link')).toHaveLength(6);
    for (const [name, href] of [
      ['Services', '/#services'],
      ['About', '/#about'],
      ['Case Studies', '/case-studies/'],
      ['Testimonials', '/#testimonials'],
      ['Deutsch', '/de/legal/'],
      ['Request a Project Estimate', '/contact/'],
    ]) {
      expect(within(navigation).getByRole('link', { name, exact: true }).getAttribute('href')).toBe(href);
    }
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.getElementById('main-content').hasAttribute('inert')).toBe(false);
    await user.click(summary);
    expect(details.open).toBe(false);
  });

  it('keeps native navigation out of the normal JavaScript header', () => {
    const { container } = render(<MemoryRouter><Header /></MemoryRouter>);
    expect(container.querySelector('details')).toBeNull();
    expect(screen.getByRole('button', { name: 'Toggle navigation menu' })).toBeTruthy();
  });

  it('serves the 30px logo from 60px/90px derivatives in the bar and the drawer (#252)', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));

    // The open drawer makes the bar inert, so include hidden links to reach both marks.
    const marks = screen
      .getAllByRole('link', { name: 'Vivek Patel home', hidden: true })
      .map((link) => link.querySelector('img'));
    expect(marks).toHaveLength(2);
    marks.forEach((img) => {
      expect(img.getAttribute('src')).toBe('/assets/logos/mylogo-60-c6065baa4d50.webp');
      expect(img.getAttribute('srcset')).toBe('/assets/logos/mylogo-60-c6065baa4d50.webp 2x, /assets/logos/mylogo-90-cbffb31a1bdc.webp 3x');
      expect(img.getAttribute('width')).toBe('30');
      expect(img.getAttribute('height')).toBe('30');
    });
  });

  it('configures the mobile menu with overscroll-contain and touch-pan-y without conflicting touch-none or inline styles', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <Header />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: 'Toggle navigation menu' }));
    const menu = document.getElementById('mobile-menu');
    expect(menu).toBeTruthy();
    expect(menu.classList.contains('overscroll-contain')).toBe(true);
    expect(menu.classList.contains('touch-pan-y')).toBe(true);
    expect(menu.classList.contains('touch-none')).toBe(false);
    expect(menu.style.touchAction).toBe('');
    expect(menu.style.overscrollBehavior).toBe('');
  });
});
