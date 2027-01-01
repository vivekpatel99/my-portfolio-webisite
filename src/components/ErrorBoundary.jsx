import React from 'react';
import { shellCopy } from '@/data/shellCopy';
import { localeFromPath, localizedPath } from '@/lib/localizedRoutes';

const getCurrentPathname = () => {
  try {
    return typeof window !== 'undefined' && typeof window.location?.pathname === 'string'
      ? window.location.pathname
      : '/';
  } catch {
    return '/';
  }
};

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      const locale = localeFromPath(getCurrentPathname());
      const copy = shellCopy[locale] ?? shellCopy.en;
      const homeHref = localizedPath('/', locale);

      return (
        <div
          className="flex min-h-screen items-center justify-center bg-[#0C0D0D] p-8 text-white"
          lang={locale}
        >
          <p>
            {copy.globalError}{' '}
            <a className="underline" href={homeHref}>
              {copy.globalErrorHome}
            </a>
          </p>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
