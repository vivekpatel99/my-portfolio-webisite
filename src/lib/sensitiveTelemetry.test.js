/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import {
  SENSITIVE_TELEMETRY_ATTRIBUTE,
  SENSITIVE_TELEMETRY_SELECTOR,
  SENSITIVE_TELEMETRY_TAG,
  SENSITIVE_TELEMETRY_TAG_VALUE,
  hasSensitiveTelemetrySource,
  isSensitiveTelemetrySource,
  shouldDropSensitiveTelemetry,
  shouldDropSensitiveUiBreadcrumb,
} from './sensitiveTelemetry';

describe('sensitive telemetry regions', () => {
  it('recognizes a descendant of the generic marker', () => {
    document.body.innerHTML = `<section ${SENSITIVE_TELEMETRY_ATTRIBUTE}="true"><button>synthetic action</button></section>`;
    const button = document.querySelector('button');

    expect(isSensitiveTelemetrySource(button)).toBe(true);
    expect(isSensitiveTelemetrySource({ target: button })).toBe(true);
    expect(isSensitiveTelemetrySource(document.querySelector('section'))).toBe(true);
    expect(hasSensitiveTelemetrySource({ telemetrySource: button })).toBe(true);
  });

  it('drops only UI breadcrumbs from marked regions', () => {
    document.body.innerHTML = `<section ${SENSITIVE_TELEMETRY_ATTRIBUTE}="true"><button>synthetic action</button></section>`;
    const button = document.querySelector('button');

    expect(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, { event: { target: button } })).toBe(true);
    expect(shouldDropSensitiveUiBreadcrumb({ category: 'fetch' }, { event: { target: button } })).toBe(false);
    expect(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, { event: { target: document.body } })).toBe(false);
  });

  it('recognizes the reserved primitive event tag without inspecting browser objects', () => {
    expect(shouldDropSensitiveTelemetry({
      tags: { [SENSITIVE_TELEMETRY_TAG]: SENSITIVE_TELEMETRY_TAG_VALUE },
    })).toBe(true);
    expect(shouldDropSensitiveTelemetry({ tags: {} })).toBe(false);
  });

  it('resolves Text nodes and SVG descendants inside marked regions', () => {
    document.body.innerHTML = `<section ${SENSITIVE_TELEMETRY_ATTRIBUTE}="true"><button>sensitive label</button><svg><path d="M0 0"></path><text>svg secret</text></svg></section>`;
    const buttonText = document.querySelector('button').firstChild;
    const svgPath = document.querySelector('path');
    const svgText = document.querySelector('text').firstChild;

    expect(buttonText.nodeType).toBe(Node.TEXT_NODE);
    expect(isSensitiveTelemetrySource(buttonText)).toBe(true);
    expect(isSensitiveTelemetrySource({ target: buttonText })).toBe(true);
    expect(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, { event: { target: buttonText } })).toBe(true);

    expect(isSensitiveTelemetrySource(svgPath)).toBe(true);
    expect(isSensitiveTelemetrySource({ target: svgPath })).toBe(true);
    expect(isSensitiveTelemetrySource({ target: svgText })).toBe(true);
    expect(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, { event: { target: svgPath } })).toBe(true);
  });

  it('falls back to sensitive currentTarget for detached Text nodes and throwing target getters', () => {
    document.body.innerHTML = `<section ${SENSITIVE_TELEMETRY_ATTRIBUTE}="true"><button>action</button></section>`;
    const section = document.querySelector('section');
    const detachedText = document.createTextNode('detached');

    expect(isSensitiveTelemetrySource({ target: detachedText, currentTarget: section })).toBe(true);

    const throwingTargetEvent = {
      get target() {
        throw new Error('blocked target');
      },
      currentTarget: section,
    };
    expect(() => isSensitiveTelemetrySource(throwingTargetEvent)).not.toThrow();
    expect(isSensitiveTelemetrySource(throwingTargetEvent)).toBe(true);

    const throwingParentElementNode = {
      get parentElement() {
        throw new Error('blocked parentElement');
      },
      parentNode: section,
    };
    expect(isSensitiveTelemetrySource({ target: throwingParentElementNode })).toBe(true);

    const throwingMethodsElement = {
      matches() { throw new Error('blocked matches'); },
      closest() { throw new Error('blocked closest'); },
    };
    expect(isSensitiveTelemetrySource({ target: throwingMethodsElement, currentTarget: section })).toBe(true);
    expect(isSensitiveTelemetrySource({ target: { ...throwingMethodsElement, closest: () => section } })).toBe(true);
    expect(isSensitiveTelemetrySource({ target: throwingMethodsElement })).toBe(false);
  });

  it('uses currentTarget from a real event dispatched on a Text node', () => {
    document.body.innerHTML = `<section ${SENSITIVE_TELEMETRY_ATTRIBUTE}="true"><button>action</button></section>`;
    const section = document.querySelector('section');
    const text = document.querySelector('button').firstChild;
    const dropped = [];
    section.addEventListener('click', (event) => {
      text.remove();
      dropped.push(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, { event }));
      dropped.push(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, event));
    });

    text.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(dropped).toEqual([true, true]);
  });

  it('preserves currentTarget on direct hints and guards throwing hint getters', () => {
    document.body.innerHTML = `<section ${SENSITIVE_TELEMETRY_ATTRIBUTE}="true"><button>action</button></section>`;
    const section = document.querySelector('section');
    const detachedText = document.createTextNode('detached');

    expect(shouldDropSensitiveUiBreadcrumb(
      { category: 'ui.click' },
      { target: detachedText, currentTarget: section },
    )).toBe(true);

    const throwingEventHint = {
      get event() {
        throw new Error('blocked event');
      },
      currentTarget: section,
    };
    expect(() => shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, throwingEventHint)).not.toThrow();
    expect(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, throwingEventHint)).toBe(true);

    const fullyThrowingHint = {
      get event() { throw new Error('blocked event'); },
      get target() { throw new Error('blocked target'); },
      get currentTarget() { throw new Error('blocked currentTarget'); },
    };
    expect(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, fullyThrowingHint)).toBe(false);

    const throwingContext = {
      get telemetrySource() { throw new Error('blocked context'); },
    };
    expect(hasSensitiveTelemetrySource(throwingContext)).toBe(false);
  });

  it('returns false without throwing for non-sensitive, detached, or null targets', () => {
    document.body.innerHTML = '<main><button>public action</button></main>';
    const publicButton = document.querySelector('button');
    const publicText = publicButton.firstChild;
    const detachedText = document.createTextNode('detached');

    expect(isSensitiveTelemetrySource(null)).toBe(false);
    expect(isSensitiveTelemetrySource(undefined)).toBe(false);
    expect(isSensitiveTelemetrySource(publicButton)).toBe(false);
    expect(isSensitiveTelemetrySource({ target: publicText })).toBe(false);
    expect(isSensitiveTelemetrySource({ target: detachedText })).toBe(false);
    expect(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, null)).toBe(false);
    expect(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, { event: null })).toBe(false);
    expect(shouldDropSensitiveUiBreadcrumb({ category: 'ui.click' }, { event: { target: publicText } })).toBe(false);
  });
});
