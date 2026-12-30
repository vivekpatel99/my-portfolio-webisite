import { fireEvent } from '@testing-library/react';

// Observe the router's decision after React handles the click, then stop
// jsdom from attempting a full document navigation it cannot perform.
export function clickAllowsNavigation(link, modifiers) {
  let allowed;
  const observe = (event) => {
    allowed = !event.defaultPrevented;
    event.preventDefault();
  };
  document.addEventListener('click', observe, { once: true });
  try {
    fireEvent.click(link, modifiers);
    return allowed;
  } finally {
    document.removeEventListener('click', observe);
  }
}
