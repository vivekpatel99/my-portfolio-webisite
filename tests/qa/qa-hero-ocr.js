import { expect } from './qa-test.js';

/**
 * Step the paused page clock through one full pair handoff.
 * The cycle waits until the outgoing fade is rendered, so a fixed clock jump
 * never reaches the next pair.
 */
export async function advancePair(page, hero, delay = 2000) {
  await page.clock.runFor(delay);
  await expect(hero).toHaveAttribute('data-hero-highlight-phase', 'leaving');
  await expect.poll(() => hero.locator('.invoice-field-corners > .hero-field-label').evaluateAll((labels) =>
    labels.map((label) => Number(getComputedStyle(label).opacity))), { intervals: [20] }).toEqual([0, 0]);
  await page.clock.runFor(100);
  await expect(hero).toHaveAttribute('data-hero-highlight-phase', 'entering');
  await page.clock.runFor(100);
  await expect(hero).toHaveAttribute('data-hero-highlight-phase', 'steady');
}

/** Geometry only, without highlight state, so results can be compared across pairs. */
export const readHeroOcrGeometry = (invoice) => invoice.locator('[data-hero-field]').evaluateAll((fields) => fields.map((field) => {
  const frame = field.getBoundingClientRect();
  const label = field.querySelector('.hero-field-label').getBoundingClientRect();
  const value = field.querySelector('.hero-field-value').getBoundingClientRect();
  const column = field.parentElement.getBoundingClientRect();
  return {
    id: field.dataset.heroField,
    x: frame.x, y: frame.y, width: frame.width, height: frame.height,
    labelLeft: label.left - frame.left,
    labelRight: frame.right - label.right,
    labelCenter: label.top + label.height / 2 - frame.top,
    cornerTop: Number.parseFloat(getComputedStyle(field, '::before').top),
    valueGap: value.top - label.bottom,
    valueLeft: value.left - frame.left,
    valueRight: frame.right - value.right,
    columnLeft: frame.left - column.left,
    columnRight: column.right - frame.right,
  };
}));
