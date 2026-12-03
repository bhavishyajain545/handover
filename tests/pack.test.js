import test from 'node:test';
import assert from 'node:assert/strict';

import { buildPack, packForAgent } from '../src/engine/pack.js';
import { buildReport, escapeHtml } from '../src/engine/report.js';
import { validatePlan, planStatus, coverFor, planSummary, canChangePlan } from '../src/engine/plan.js';
import { resolveWindow } from '../src/engine/dates.js';
import { workItemFrom, authoredPullRequestFrom, reviewRequestFrom, goalFrom, pageFrom } from '../src/engine/items.js';
import { NOW, PRIYA, SAM, LEE, user, workNode, prNode, goalNode, pageNode } from './fixtures.js';

const window = resolveWindow({ from: '2026-12-08', to: '2026-12-19' }, NOW).window;
const person = { id: PRIYA, name: 'Priya Nair' };
const candidates = [
  { id: SAM, name: 'Sam Okafor', teams: ['Payments'], openWork: 1 },
  { id: LEE, name: 'Lee Chen', teams: ['Payments'], openWork: 4 },
];
const todo = { name: 'To Do', statusCategory: { key: 'new' } };

const items = () => [
  reviewRequestFrom(prNode({ id: 'pr-9', url: 'https://git.example.com/pay/pull/9', title: 'Add refund webhook', author: user(SAM, 'Sam Okafor'), reviewers: [{ approvalStatus: 'UNAPPROVED', user: user(PRIYA, 'Priya Nair') }, { approvalStatus: 'UNAPPROVED', user: user(LEE, 'Lee Chen') }] }), PRIYA),
  workItemFrom(workNode({ key: 'PAY-1', dueAt: '2026-12-10' })),
  workItemFrom(workNode({ key: 'PAY-2', summary: 'Tidy the backlog', status: todo })),
  workItemFrom(workNode({ key: 'PAY-3', summary: 'Shipped already', status: { name: 'Done', statusCategory: { key: 'done' } } })),
  authoredPullRequestFrom(prNode({ reviewers: [{ approvalStatus: 'APPROVED', user: user(LEE, 'Lee Chen') }] })),
  goalFrom(goalNode()),
  pageFrom(pageNode()),
];

const pack = (over = {}) => buildPack({ person, window, items: items(), candidates, sources: [{ id: 'work', label: 'Assigned work items', read: true, count: 3 }], now: NOW, ...over });

test('the pack sorts items into sections, most urgent first, and drops what needs no handover', () => {
  const p = pack();
  assert.deepEqual(p.sections.map((s) => s.kind), ['review', 'work', 'pullRequest', 'goal', 'page']);
  assert.deepEqual(p.sections[1].items.map((i) => [i.ref, i.level]), [['PAY-1', 'act'], ['PAY-2', 'fyi']]);
  assert.deepEqual(p.counts, { total: 6, act: 3, watch: 1, fyi: 2, waiting: 1, needCover: 4, confirmed: 0, suggested: 4, uncovered: 0 });
  assert.equal(p.headline, "3 items need an owner before 8 Dec; 1 person is waiting on Priya Nair's review.");
  assert.equal(p.readiness, 'open');
  assert.deepEqual(p.window, { from: '2026-12-08', to: '2026-12-19', days: 12 });
});

test('each item that needs a cover gets one with reasons, and items that can wait get none', () => {
  const p = pack();
  const review = p.sections[0].items[0];
  // Sam wrote the pull request, so Lee, the other reviewer, covers the review.
  assert.equal(review.cover.id, LEE);
  assert.equal(review.coverSource, 'suggested');
  assert.equal(review.waiting.name, 'Sam Okafor');
  const wait = p.sections[1].items[1];
  assert.equal(wait.needsCover, false);
  assert.equal(wait.cover, null);
  assert.equal(p.covers.reduce((n, c) => n + c.items, 0), 4);
});

test('a saved plan for the same dates overrides suggestions and marks them confirmed', () => {
  const plan = { person, from: '2026-12-08', to: '2026-12-19', defaultCover: { id: SAM, name: 'Sam' }, covers: { 'PAY-1': { id: LEE, name: 'Lee (old name)' } }, note: 'Back on the 21st.' };
  const p = pack({ plan });
  const pay1 = p.sections[1].items[0];
  assert.deepEqual(pay1.cover, { id: LEE, name: 'Lee Chen' });
  assert.equal(pay1.coverSource, 'plan');
  assert.equal(p.counts.confirmed, 4);
  assert.equal(p.readiness, 'ready');
  assert.equal(p.plan.applies, true);
  // Items that can wait stay without a cover even when the plan has a default.
  assert.equal(p.sections[1].items[1].cover, null);
});

test('a plan for other dates is shown but does not apply', () => {
  const plan = { person, from: '2026-11-01', to: '2026-11-05', defaultCover: { id: SAM, name: 'Sam' }, covers: {}, note: '' };
  const p = pack({ plan });
  assert.equal(p.plan.applies, false);
  assert.equal(p.counts.confirmed, 0);
  assert.equal(p.readiness, 'open');
});

test('a plan that names only some items is partly ready', () => {
  const plan = { person, from: '2026-12-08', to: '2026-12-19', defaultCover: null, covers: { 'PAY-1': { id: SAM, name: 'Sam' } }, note: '' };
  const p = pack({ plan });
  assert.equal(p.readiness, 'partly');
  assert.equal(p.counts.confirmed, 1);
});

test('with nobody to cover, items are listed as uncovered rather than hidden', () => {
  const p = pack({ candidates: [] });
  assert.equal(p.counts.uncovered, 4);
  assert.equal(p.covers.length, 0);
});

test('headlines for the quiet cases', () => {
  assert.match(pack({ items: [] }).headline, /Nothing Priya Nair has in flight is visible to you/);
  assert.equal(pack({ items: [] }).readiness, 'nothing-needed');
  assert.match(pack({ items: [workItemFrom(workNode({ status: todo }))] }).headline, /Nothing needs an owner while Priya Nair is away. 1 item can wait/);
  assert.match(pack({ items: [goalFrom(goalNode())] }).headline, /Nothing is urgent, but 1 item needs someone watching/);
});

test('the agent view is short, says suggested or confirmed, and repeats what could not be read', () => {
  const view = packForAgent(pack({ dataGaps: ['Calendar events could not be read from the Teamwork Graph.'] }));
  assert.equal(view.person, 'Priya Nair');
  assert.equal(view.away, '2026-12-08 to 2026-12-19 (12 days)');
  assert.equal(view.needsAnOwner.length, 3);
  assert.equal(view.needsAnOwner[0].waitingPerson, 'Sam Okafor');
  assert.equal(view.needsAnOwner[0].coverStatus, 'suggested, not confirmed');
  assert.equal(view.needsAnOwner[1].key, 'PAY-1');
  assert.equal(view.keepAnEyeOn.length, 1);
  assert.equal(view.canWaitCount, 2);
  assert.deepEqual(view.couldNotRead, ['Calendar events could not be read from the Teamwork Graph.']);
  assert.deepEqual(view.readFromTeamworkGraph, ['Assigned work items: 3']);
  assert.match(packForAgent(pack({ candidates: [] })).needsAnOwner[0].coverStatus, /nobody suggested/);
});

test('the Confluence page escapes everything that came from outside', () => {
  const hostile = [workItemFrom(workNode({ key: 'PAY-9', summary: '<script>alert(1)</script> & "quotes"', webUrl: 'https://example.atlassian.net/browse/PAY-9?a=1&b=2', dueAt: '2026-12-10' }))];
  const report = buildReport(pack({ items: hostile, dataGaps: ['<b>gap</b>'] }), { generatedBy: 'Sam <admin>', now: NOW });
  assert.equal(report.title, 'Handover: Priya Nair, 2026-12-08 to 2026-12-19');
  assert.ok(!report.body.includes('<script>'));
  assert.ok(report.body.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;quotes&quot;'));
  assert.ok(report.body.includes('href="https://example.atlassian.net/browse/PAY-9?a=1&amp;b=2"'));
  assert.ok(report.body.includes('&lt;b&gt;gap&lt;/b&gt;'));
  assert.ok(report.body.includes('by Sam &lt;admin&gt;'));
  assert.ok(report.body.includes(`<ri:user ri:account-id="${SAM}" />`));
  assert.equal(escapeHtml('a\u0000b\u0008c'), 'abc');
});

test('the Confluence page lists who covers, each section, and what is uncovered', () => {
  const full = buildReport(pack(), { now: NOW });
  assert.ok(full.body.includes('<h2>Who is covering</h2>'));
  assert.ok(full.body.includes('<h2>Reviews other people are waiting on (1)</h2>'));
  assert.ok(full.body.includes('(suggested)'));
  assert.ok(full.body.includes('<em>Not needed</em>'));
  const bare = buildReport(pack({ candidates: [] }), { now: NOW });
  assert.ok(bare.body.includes('4 items have no cover yet.'));
  assert.ok(buildReport(pack({ items: [] }), { now: NOW }).body.includes('Nothing in flight was found.'));
});

test('a plan is validated before it is stored', () => {
  const good = validatePlan({ person, from: '2026-12-08', to: '2026-12-19', defaultCover: { id: SAM, name: ' Sam   Okafor ' }, covers: { 'PAY-1': { id: LEE, name: 'Lee' } }, note: ' Back soon. ' }, NOW);
  assert.equal(good.ok, true);
  assert.deepEqual(good.plan, { person, from: '2026-12-08', to: '2026-12-19', defaultCover: { id: SAM, name: 'Sam Okafor' }, covers: { 'PAY-1': { id: LEE, name: 'Lee' } }, note: 'Back soon.' });

  const bad = validatePlan({ person: { id: 'x y' }, from: '2026-12-19', to: '2026-12-08', note: 'n'.repeat(501) }, NOW);
  assert.equal(bad.ok, false);
  assert.equal(bad.errors.length, 3);

  const self = validatePlan({ person, defaultCover: person, covers: { A: person } }, NOW);
  assert.deepEqual(self.errors, ['A person cannot cover for themselves.']);

  const junk = validatePlan({ person, covers: { A: { id: 'no' }, ['r'.repeat(401)]: { id: SAM } } }, NOW);
  assert.equal(junk.ok, false);
  assert.equal(validatePlan({ person, covers: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`K-${i}`, { id: SAM, name: 'Sam' }])) }, NOW).ok, false);
  // An array is not a cover map; it is ignored rather than trusted.
  assert.deepEqual(validatePlan({ person, covers: [{ id: SAM }] }, NOW).plan.covers, {});
});

test('plan status, cover lookup, summary and who may change it', () => {
  const plan = { person, from: '2026-12-08', to: '2026-12-19', defaultCover: { id: SAM, name: 'Sam' }, covers: { 'PAY-1': { id: LEE, name: 'Lee' } }, note: 'n', createdBy: { id: SAM, name: 'Sam' } };
  assert.equal(planStatus(plan, NOW), 'upcoming');
  assert.equal(planStatus(plan, Date.UTC(2026, 11, 8)), 'active');
  assert.equal(planStatus(plan, Date.UTC(2026, 11, 19, 23, 59)), 'active');
  assert.equal(planStatus(plan, Date.UTC(2026, 11, 20)), 'ended');
  assert.equal(planStatus({}, NOW), 'ended');
  assert.equal(coverFor(plan, 'PAY-1').id, LEE);
  assert.equal(coverFor(plan, 'PAY-2').id, SAM);
  assert.equal(coverFor(plan, 'constructor').id, SAM);
  assert.equal(coverFor({ covers: {} }, 'PAY-2'), null);
  assert.equal(coverFor(null, 'PAY-1'), null);
  const summary = planSummary(plan, NOW);
  assert.equal(summary.itemsWithNamedCover, 1);
  assert.equal(summary.covers, undefined);
  assert.equal(canChangePlan(plan, PRIYA), true);
  assert.equal(canChangePlan(plan, SAM), true);
  assert.equal(canChangePlan(plan, LEE), false);
  assert.equal(canChangePlan(plan, undefined), false);
});
