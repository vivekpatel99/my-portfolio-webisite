import React, { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { clearPendingCollectionReturnFocus } from '@/lib/caseStudyBrowsing';
import { findTranslatedRoute } from '@/lib/localizedRoutes';
import { focusNavigationTarget } from '@/lib/focusTarget';
import { prefersReducedMotion } from '@/lib/useReducedMotionPreference';

const ScrollToTop = () => {
  const { pathname, search, hash, key } = useLocation();
  const navigationType = useNavigationType();
  const route = findTranslatedRoute(pathname)?.en;
  const isInitialRenderRef = useRef(true);

  useEffect(() => {
    if (route !== '/case-studies') clearPendingCollectionReturnFocus();

    // Leave focus at the document start on first load without a hash.
    const shouldFocusMain = !isInitialRenderRef.current;
    isInitialRenderRef.current = false;

    const focusMainAfterNavigation = () => {
      if (!shouldFocusMain) return undefined;
      // WebKit needs a frame after drawer inert cleanup before main can receive focus.
      const frameId = window.requestAnimationFrame(() => {
        const main = document.getElementById('main-content');
        if (route === '/contact'
          && main?.contains(document.activeElement)
          && document.activeElement?.hasAttribute('data-contact-outcome-focus')) return;
        if (route === '/case-studies'
          && main?.contains(document.activeElement)
          && document.activeElement?.hasAttribute('data-collection-return-focus')) return;
        if (!main?.querySelector('[data-route-error]')) focusNavigationTarget(main);
      });
      return () => window.cancelAnimationFrame(frameId);
    };

    if (!hash && route === '/case-studies') {
      if (navigationType === 'PUSH' && new URLSearchParams(search).get('resume') !== '1') {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      }
      return focusMainAfterNavigation();
    }
    if (hash) {
      let id;
      try {
        id = decodeURIComponent(hash.slice(1));
      } catch (error) {
        if (error instanceof URIError) return undefined;
        throw error;
      }
      if (!id) return undefined;
      let attempts = 0;
      const intervalId = window.setInterval(() => {
        const target = document.getElementById(id);
        attempts += 1;

        if (target) {
          target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
          focusNavigationTarget(target);
          window.clearInterval(intervalId);
        }

        if (attempts >= 20) {
          window.clearInterval(intervalId);
        }
      }, 100);

      return () => window.clearInterval(intervalId);
    }

    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    return focusMainAfterNavigation();
  }, [route, search, hash, key, navigationType]);

  return null;
};

export default ScrollToTop;
