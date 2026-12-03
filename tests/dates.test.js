import test from 'node:test';
import assert from 'node:assert/strict';

import { parseDay, formatDay, shortDay, toMs, resolveWindow, inWindow, daysBetween, lookAheadDuration, DAY_MS } from '../src/engine/dates.js';
import { NOW } from './fixtures.js';

test('a day is parsed only when it is a real calendar date', () => {
  assert.equal(parseDay('2026-12-08'), Date.UTC(2026, 11, 8));
  assert.equal(parseDay(' 2026-12-08 '), Date.UTC(2026, 11, 8));
  assert.equal(parseDay('2026-02-31'), null);
  assert.equal(parseDay('2026-13-01'), null);
  assert.equal(parseDay('08/12/2026'), null);
  assert.equal(parseDay('2026-12-08T00:00:00Z'), null);
  assert.equal(parseDay(null), null);
  assert.equal(formatDay(Date.UTC(2026, 11, 8)), '2026-12-08');
  assert.equal(formatDay(NaN), '');
});

test('short dates carry the year only when it differs from now', () => {
  assert.equal(shortDay(Date.UTC(2026, 11, 8), NOW), '8 Dec');
  assert.equal(shortDay(Date.UTC(2027, 0, 4), NOW), '4 Jan 2027');
  assert.equal(shortDay(null, NOW), '');
});

test('graph timestamps in any form become milliseconds', () => {
  assert.equal(toMs('2026-12-10T10:00:00Z'), Date.UTC(2026, 11, 10, 10));
  assert.equal(toMs('2026-12-10'), Date.UTC(2026, 11, 10));
  assert.equal(toMs(1796896800000), 1796896800000);
  assert.equal(toMs('1796896800000'), 1796896800000);
  assert.equal(toMs(''), null);
  assert.equal(toMs(undefined), null);
  assert.equal(toMs('soon'), null);
});

test('an absence defaults to fourteen days from today', () => {
  const { ok, window } = resolveWindow({}, NOW);
  assert.equal(ok, true);
  assert.equal(window.from, '2026-12-03');
  assert.equal(window.to, '2026-12-16');
  assert.equal(window.days, 14);
  assert.equal(window.end - window.start, 14 * DAY_MS - 1);
});

test('an absence is checked before anything is read', () => {
  assert.equal(resolveWindow({ from: '2026-12-08', to: '2026-12-19' }, NOW).window.days, 12);
  assert.equal(resolveWindow({ from: '2026-12-08', to: '2026-12-08' }, NOW).window.days, 1);
  assert.match(resolveWindow({ from: '2026-12-19', to: '2026-12-08' }, NOW).error, /before the first day/);
  assert.match(resolveWindow({ from: 'tomorrow' }, NOW).error, /first day away must be a date/);
  assert.match(resolveWindow({ from: '2026-12-08', to: 'x' }, NOW).error, /last day away must be a date/);
  assert.match(resolveWindow({ from: '2026-01-01', to: '2027-06-01' }, NOW).error, /at most 366 days/);
  assert.match(resolveWindow({ from: '2024-01-01', to: '2024-01-05' }, NOW).error, /more than a year ago/);
});

test('window helpers', () => {
  const { window } = resolveWindow({ from: '2026-12-08', to: '2026-12-19' }, NOW);
  assert.equal(inWindow(Date.UTC(2026, 11, 8), window), true);
  assert.equal(inWindow(Date.UTC(2026, 11, 19, 23, 59), window), true);
  assert.equal(inWindow(Date.UTC(2026, 11, 20), window), false);
  assert.equal(inWindow(null, window), false);
  assert.equal(daysBetween(Date.UTC(2026, 11, 8), Date.UTC(2026, 11, 11)), 3);
  assert.equal(daysBetween(Date.UTC(2026, 11, 11), Date.UTC(2026, 11, 8)), 0);
  assert.equal(lookAheadDuration(window, NOW), 'P17D');
  assert.equal(lookAheadDuration(resolveWindow({ from: '2026-11-01', to: '2026-11-02' }, NOW).window, NOW), 'P1D');
});
