/**
 * @vitest-environment jsdom
 */
import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildSiteCss } from '../../../tools/build-site-css.js';
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from './toast';

function collectEmittedClassNames(root) {
  const classNames = new Set();
  root.walkRules((rule) => {
    selectorParser((selectors) => {
      selectors.walkClasses((className) => classNames.add(className.value));
    }).processSync(rule.selector);
  });
  return classNames;
}

function renderToast(variant) {
  render(
    <ToastProvider>
      <Toast open variant={variant} data-testid="toast">
        <ToastTitle>Missing Fields</ToastTitle>
        <ToastDescription>Please fill in all required fields.</ToastDescription>
        <ToastClose />
      </Toast>
      <ToastViewport />
    </ToastProvider>,
  );
  return screen.getByTestId('toast');
}

function classesOf(element) {
  return element.className.split(/\s+/);
}

describe('Toast', () => {
  let emittedClasses;
  beforeAll(async () => {
    emittedClasses = collectEmittedClassNames(postcss.parse(await buildSiteCss()));
  });

  afterEach(() => cleanup());

  it('gives the destructive variant semantic surface and border utilities that emit CSS', () => {
    const toast = renderToast('destructive');
    const classes = classesOf(toast);

    expect(classes).toContain('bg-destructive');
    expect(classes).toContain('border-destructive');
    expect(classes).not.toContain('bg-[hsl(var(--destructive))]');
    expect(classes).not.toContain('border-[hsl(var(--destructive))]');

    expect(emittedClasses.has('bg-destructive')).toBe(true);
    expect(emittedClasses.has('border-destructive')).toBe(true);
  });

  it('emits the toast animations and their reduced-motion overrides', () => {
    const classes = classesOf(renderToast('default'));
    for (const utility of [
      'data-[state=open]:animate-in',
      'data-[state=open]:slide-in-from-top-full',
      'data-[state=closed]:animate-out',
      'data-[state=closed]:fade-out-80',
      'data-[state=closed]:slide-out-to-right-full',
      'data-[swipe=end]:animate-out',
      'motion-reduce:data-[state=open]:animate-none',
      'motion-reduce:data-[state=closed]:animate-none',
    ]) {
      expect(classes).toContain(utility);
      expect(emittedClasses.has(utility), utility).toBe(true);
    }
  });

  it('does not slide the toast when the visitor prefers reduced motion', () => {
    const classes = classesOf(renderToast('destructive'));

    expect(classes).toContain('motion-reduce:data-[state=open]:animate-none');
    expect(classes).toContain('motion-reduce:data-[state=closed]:animate-none');
    // A cancelled swipe otherwise slides back through `transition-all`.
    expect(classes).toContain('motion-reduce:transition-none');
  });

  it('names the close control and hides the decorative icon', () => {
    renderToast('destructive');

    const close = screen.getByRole('button', { name: 'Dismiss notification' });
    expect(close.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps the close control visible on devices without hover or with any touch pointer', () => {
    renderToast('default');

    const close = screen.getByRole('button', { name: 'Dismiss notification' });
    expect(classesOf(close)).toContain('[@media(hover:none)]:opacity-100');
    // Touch laptops report `hover: hover` for their trackpad, yet a finger tap cannot hover.
    expect(classesOf(close)).toContain('[@media(any-pointer:coarse)]:opacity-100');
  });
  it('emits CSS for semantic ToastAction hover and destructive states', async () => {
    render(
      <ToastProvider>
        <Toast open variant="destructive">
          <ToastAction altText="Undo">Undo</ToastAction>
        </Toast>
        <ToastViewport />
      </ToastProvider>,
    );
    const action = await screen.findByRole('button', { name: 'Undo' });
    const destructiveClasses = [...action.classList].filter((className) =>
      className.startsWith('group-[.destructive]'),
    );

    expect(destructiveClasses).toEqual(expect.arrayContaining([
      'group-[.destructive]:border-destructive/30',
      'group-[.destructive]:hover:border-destructive/30',
      'group-[.destructive]:hover:bg-destructive',
      'group-[.destructive]:hover:text-destructive-foreground',
      'group-[.destructive]:focus:ring-destructive',
    ]));
    expect(destructiveClasses.filter((className) => !emittedClasses.has(className))).toEqual([]);
    expect(emittedClasses.has('hover:bg-secondary')).toBe(true);
  });
});
