import test from 'node:test';
import assert from 'node:assert/strict';

import { suggestCovers, needsCover } from '../src/engine/cover.js';
import { PRIYA, SAM, LEE, NOOR } from './fixtures.js';

const sam = (over = {}) => ({ id: SAM, name: 'Sam Okafor', teams: ['Payments'], openWork: 2, ...over });
const lee = (over = {}) => ({ id: LEE, name: 'Lee Chen', teams: ['Payments'], openWork: 2, ...over });
const noor = (over = {}) => ({ id: NOOR, name: 'Noor Haddad', teams: [], openWork: 0, ...over });
const item = (ref, over = {}) => ({ kind: 'work', ref, title: ref, level: 'act', people: [], ...over });

test('only items that cannot wait get a cover', () => {
  assert.equal(needsCover('act'), true);
  assert.equal(needsCover('watch'), true);
  assert.equal(needsCover('fyi'), false);
  const out = suggestCovers([item('A'), item('B', { level: 'fyi' })], [sam()], { personId: PRIYA });
  assert.deepEqual([...out.keys()], ['A']);
});

test('nobody is suggested when there are no candidates, and never the person themselves', () => {
  assert.equal(suggestCovers([item('A')], [], { personId: PRIYA }).size, 0);
  assert.equal(suggestCovers([item('A')], [{ id: PRIYA, name: 'Priya', teams: ['Payments'], openWork: 0 }], { personId: PRIYA }).size, 0);
});

test('someone already linked to the item beats a less busy teammate', () => {
  const out = suggestCovers([item('A', { people: [{ id: SAM, name: 'Sam Okafor', role: 'reporter' }] })], [sam({ openWork: 5 }), lee({ openWork: 0 })], { personId: PRIYA });
  const s = out.get('A');
  assert.equal(s.cover.id, SAM);
  assert.equal(s.basis, 'context');
  assert.deepEqual(s.why, ['Raised this work item', 'Same team (Payments)', '5 open work items of their own']);
  assert.deepEqual(s.alternatives, [{ id: LEE, name: 'Lee Chen' }]);
});

test('with no link to the item, the least loaded teammate is suggested and labelled as such', () => {
  const s = suggestCovers([item('A')], [sam({ openWork: 6 }), lee({ openWork: 1 })], { personId: PRIYA }).get('A');
  assert.equal(s.cover.id, LEE);
  assert.equal(s.basis, 'load');
  assert.deepEqual(s.why, ['Same team (Payments)', '1 open work item of their own']);
});

test('the author of a pull request is never asked to review it', () => {
  const review = item('review:1', { kind: 'review', people: [{ id: SAM, name: 'Sam Okafor', role: 'author' }, { id: LEE, name: 'Lee Chen', role: 'co-reviewer' }] });
  const out = suggestCovers([review], [sam({ openWork: 0 }), lee({ openWork: 9 })], { personId: PRIYA });
  assert.equal(out.get('review:1').cover.id, LEE);
  assert.equal(out.get('review:1').why[0], 'Already a reviewer on this pull request');
  // When the author is the only candidate, nobody is suggested.
  assert.equal(suggestCovers([review], [sam()], { personId: PRIYA }).size, 0);
});

test('items are spread so one teammate does not inherit everything', () => {
  const items = ['A', 'B', 'C', 'D'].map((ref) => item(ref));
  const out = suggestCovers(items, [sam({ openWork: 0 }), lee({ openWork: 0 })], { personId: PRIYA });
  const counts = {};
  for (const s of out.values()) counts[s.cover.name] = (counts[s.cover.name] ?? 0) + 1;
  assert.deepEqual(counts, { 'Lee Chen': 2, 'Sam Okafor': 2 });
});

test('urgent items are placed first, whatever order they arrive in', () => {
  const linked = [{ id: SAM, name: 'Sam Okafor', role: 'reporter' }];
  const out = suggestCovers(
    [item('watch-1', { level: 'watch', people: linked }), item('act-1', { people: linked })],
    [sam({ openWork: 0 }), lee({ openWork: 0 })],
    { personId: PRIYA },
  );
  // Sam is spent on the urgent item first; the watch item still goes to Sam only if he remains the best fit.
  assert.equal(out.get('act-1').cover.id, SAM);
  assert.ok(out.get('watch-1'));
});

test('a collaborator outside the team can be suggested, with the link as the reason', () => {
  const items = [
    item('A', { people: [{ id: NOOR, name: 'Noor Haddad', role: 'reporter' }] }),
    item('B', { people: [{ id: NOOR, name: 'Noor Haddad', role: 'reporter' }] }),
  ];
  const s = suggestCovers(items, [noor(), sam({ openWork: 8 })], { personId: PRIYA }).get('A');
  assert.equal(s.cover.id, NOOR);
  assert.deepEqual(s.why, ['Raised this work item', 'Linked to 1 other item in this handover', 'No open work items of their own']);
});

test('an unknown or capped workload is said honestly', () => {
  const unknown = suggestCovers([item('A')], [sam({ openWork: null })], { personId: PRIYA }).get('A');
  assert.deepEqual(unknown.why, ['Same team (Payments)']);
  const capped = suggestCovers([item('A')], [sam({ openWork: 25, openWorkCapped: true })], { personId: PRIYA }).get('A');
  assert.equal(capped.why[1], '25+ open work items of their own');
});

test('ties are broken the same way every time', () => {
  const a = suggestCovers([item('A')], [lee(), sam()], { personId: PRIYA }).get('A').cover.name;
  const b = suggestCovers([item('A')], [sam(), lee()], { personId: PRIYA }).get('A').cover.name;
  assert.equal(a, 'Lee Chen');
  assert.equal(b, 'Lee Chen');
});
