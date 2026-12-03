import test from 'node:test';
import assert from 'node:assert/strict';

import { READS, PAGE, MAX_LINKED_LOOKUPS, BATCH, RETRY_DELAYS_MS, inBatches, readConnection, personItems, teamMembers, openWorkCount, workItemAri, rethrowIfConsentNeeded } from '../src/services/graph.js';
import { resolveWindow } from '../src/engine/dates.js';
import {
  NOW, CLOUD, PRIYA, SAM, LEE, BOT, user, workNode, prNode, goalNode, projectNode, pageNode, meetingNode, teamNode, json, connection, fakeGraph,
} from './fixtures.js';

const window = resolveWindow({ from: '2026-12-08', to: '2026-12-19' }, NOW).window;
const ARI = `ari:cloud:identity::user/${PRIYA}`;

test('every read is a named operation the API accepts, and never interpolates input', () => {
  for (const [name, spec] of Object.entries(READS)) {
    assert.match(spec.operation, /^handover_[a-zA-Z]{4,}$/, name);
    assert.ok(spec.query.includes(`query ${spec.operation}(`), name);
    assert.ok(spec.query.includes(`first: ${PAGE}`), name);
    assert.ok(spec.query.includes('$id: ID!'), name);
    assert.ok(spec.query.includes('pageInfo { hasNextPage endCursor }'), name);
  }
  assert.equal(PAGE, 25);
});

test('a connection is read page by page', async () => {
  const graph = fakeGraph({
    handover_assignedWork: ({ after }) => (after === null ? connection([workNode({ key: 'PAY-1' })], 'c1') : connection([workNode({ key: 'PAY-2' })])),
  });
  const out = await readConnection(graph, 'work', ARI);
  assert.equal(out.read, true);
  assert.equal(out.gap, null);
  assert.deepEqual(out.nodes.map((n) => n.key), ['PAY-1', 'PAY-2']);
  assert.deepEqual(graph.calls.map((c) => c.variables), [{ id: ARI, after: null }, { id: ARI, after: 'c1' }]);
  assert.equal(graph.calls[0].operationName, 'handover_assignedWork');
});

test('reading stops at the page limit and says so', async () => {
  const graph = fakeGraph({ handover_assignedWork: () => connection([workNode()], 'next') });
  const out = await readConnection(graph, 'work', ARI, { maxPages: 2 });
  assert.equal(graph.calls.length, 2);
  assert.equal(out.truncated, true);
  assert.equal(out.gap, 'Assigned work items: only the first 50 were read.');
});

test('a failure is reported as a gap, whether it is an HTTP error, an error inside a 200, or a thrown error', async () => {
  const http = await readConnection(fakeGraph({ handover_teams: () => json({}, 503) }), 'teams', ARI);
  assert.equal(http.read, false);
  assert.equal(http.gap, 'Teams could not be read from the Teamwork Graph (HTTP 503).');

  const inside = await readConnection(fakeGraph({ handover_teams: () => json({ data: null, errors: [{ message: 'scope missing' }] }) }), 'teams', ARI);
  assert.equal(inside.read, false);
  assert.equal(inside.gap, 'Teams could not be read from the Teamwork Graph.');

  const thrown = await readConnection({ retryDelays: [0, 0], request: async () => { throw new Error('network'); } }, 'teams', ARI);
  assert.equal(thrown.gap, 'Teams could not be read from the Teamwork Graph.');

  // Partial errors with data still count as read.
  const partial = await readConnection(fakeGraph({ handover_teams: () => json({ data: { result: { edges: [{ node: teamNode('t1', 'Payments') }], pageInfo: { hasNextPage: false } } }, errors: [{ message: 'one field failed' }] }) }), 'teams', ARI);
  assert.equal(partial.read, true);
  assert.equal(partial.nodes.length, 1);
});

test('a read that fails is tried again before it is reported as a gap', async () => {
  let attempts = 0;
  const flaky = fakeGraph({ handover_teams: () => { attempts += 1; return attempts < 3 ? json({}, 429) : connection([teamNode('t1', 'Payments')]); } });
  const out = await readConnection(flaky, 'teams', ARI);
  assert.equal(attempts, 3);
  assert.equal(out.read, true);
  assert.equal(out.gap, null);

  // An error inside a 200, then a thrown error, then success.
  let n = 0;
  const mixed = fakeGraph({ handover_teams: () => { n += 1; if (n === 1) return json({ errors: [{ message: 'busy' }] }); if (n === 2) throw new Error('reset'); return connection([]); } });
  assert.equal((await readConnection(mixed, 'teams', ARI)).read, true);

  // Three failures are final, and the last failure is the one reported.
  const dead = fakeGraph({ handover_teams: () => json({}, 503) });
  const gone = await readConnection(dead, 'teams', ARI);
  assert.equal(dead.calls.length, 3);
  // Outside tests there are three waits, so four attempts.
  assert.equal(RETRY_DELAYS_MS.length, 3);
  assert.equal(gone.gap, 'Teams could not be read from the Teamwork Graph (HTTP 503).');
});

test('the first reads for a person also go a few at a time', async () => {
  let running = 0;
  let peak = 0;
  const graph = fakeGraph();
  const original = graph.request;
  graph.request = async (...args) => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, 2));
    running -= 1;
    return original(...args);
  };
  await personItems(graph, PRIYA, window, NOW);
  assert.equal(graph.calls.length, 7);
  assert.ok(peak <= BATCH, `peak ${peak}`);
});

test('fan-out reads go a few at a time and keep their order', async () => {
  let running = 0;
  let peak = 0;
  const out = await inBatches([1, 2, 3, 4, 5, 6, 7, 8, 9], async (n) => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, 1));
    running -= 1;
    return n * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14, 16, 18]);
  assert.equal(peak, BATCH);
  assert.deepEqual(await inBatches([], async (n) => n), []);
});

test('a request for the user to allow access is never swallowed', async () => {
  const consent = Object.assign(new Error('needs auth'), { status: 'NEEDS_AUTHENTICATION_ERR' });
  await assert.rejects(readConnection({ request: async () => { throw consent; } }, 'teams', ARI), /needs auth/);
  assert.throws(() => rethrowIfConsentNeeded(Object.assign(new Error('x'), { name: 'NEEDS_AUTHENTICATION_ERR' })));
  assert.doesNotThrow(() => rethrowIfConsentNeeded(new Error('other')));
});

test('with no graph client nothing is read and nothing is invented', async () => {
  const out = await readConnection(null, 'work', ARI);
  assert.deepEqual(out, { nodes: [], read: false, truncated: false, gap: null });
  assert.deepEqual(await readConnection(fakeGraph(), 'nonsense', ARI), { nodes: [], read: false, truncated: false, gap: null });
});

test('a work item ARI is built only from a site id and a numeric issue id', () => {
  assert.equal(workItemAri(CLOUD, '10042'), `ari:cloud:jira:${CLOUD}:issue/10042`);
  assert.equal(workItemAri(CLOUD, 'PAY-1'), null);
  assert.equal(workItemAri('x" } evil', '1'), null);
});

test('everything a person has in flight is read in one pass, then pull requests on their open work', async () => {
  const graph = fakeGraph({
    handover_assignedWork: [
      workNode({ id: 'ari:issue/1', key: 'PAY-1' }),
      workNode({ id: 'ari:issue/2', key: 'PAY-2', status: { name: 'Done', statusCategory: { key: 'done' } } }),
    ],
    handover_authoredPullRequests: [prNode()],
    handover_reviewRequests: [prNode({ id: 'pr-9', url: 'https://git.example.com/pay/pull/9', author: user(SAM, 'Sam Okafor'), reviewers: [{ approvalStatus: 'UNAPPROVED', user: user(PRIYA, 'Priya Nair') }] })],
    handover_ownedGoalsAndProjects: [goalNode(), projectNode()],
    handover_recentPages: [pageNode(), { __typename: 'JiraWorkItem', key: 'PAY-1' }],
    handover_calendarEvents: [meetingNode()],
    handover_teams: [teamNode('t1', 'Payments')],
    handover_linkedPullRequests: ({ id }) => (id === 'ari:issue/1' ? [prNode({ id: 'pr-12', url: 'https://git.example.com/pay/pull/12', title: 'Linked change', author: null })] : []),
  });
  const out = await personItems(graph, PRIYA, window, NOW);

  assert.deepEqual(out.items.map((i) => i.kind), ['review', 'work', 'work', 'pullRequest', 'pullRequest', 'goal', 'project', 'meeting', 'page']);
  assert.deepEqual(out.teams, [{ id: 'ari:cloud:identity::team/t1', name: 'Payments' }]);
  assert.deepEqual(out.dataGaps, []);
  // Linked pull requests are read only for open work.
  const linkedCalls = graph.calls.filter((c) => c.operationName === 'handover_linkedPullRequests');
  assert.deepEqual(linkedCalls.map((c) => c.variables.id), ['ari:issue/1']);
  assert.equal(out.items.find((i) => i.title === 'Linked change').linkedTo, 'PAY-1');
  // The calendar is asked far enough ahead to cover the whole absence.
  assert.equal(graph.calls.find((c) => c.operationName === 'handover_calendarEvents').variables.window, 'P17D');
  assert.deepEqual(out.sources.map((s) => [s.id, s.read, s.count]), [
    ['work', true, 2], ['linked', true, 1], ['authored', true, 1], ['reviewing', true, 1], ['owned', true, 2], ['meetings', true, 1], ['pages', true, 1], ['teams', true, 1],
  ]);
  for (const call of graph.calls.filter((c) => c.operationName !== 'handover_linkedPullRequests')) assert.equal(call.variables.id, ARI);
});

test('one read failing leaves the others intact and is named', async () => {
  const graph = fakeGraph({
    handover_assignedWork: [workNode()],
    handover_ownedGoalsAndProjects: () => json({ errors: [{ message: 'boom' }] }),
    handover_calendarEvents: () => json({}, 500),
  });
  const out = await personItems(graph, PRIYA, window, NOW);
  assert.deepEqual(out.items.map((i) => i.kind), ['work']);
  assert.deepEqual(out.dataGaps, [
    'Goals and projects they own could not be read from the Teamwork Graph.',
    'Calendar events could not be read from the Teamwork Graph (HTTP 500).',
  ]);
  assert.equal(out.sources.find((s) => s.id === 'owned').read, false);
});

test('linked pull requests are read for a bounded number of open work items, and the rest is disclosed', async () => {
  const many = Array.from({ length: MAX_LINKED_LOOKUPS + 3 }, (_, i) => workNode({ id: `ari:issue/${i}`, key: `PAY-${i + 1}` }));
  const graph = fakeGraph({ handover_assignedWork: many });
  const out = await personItems(graph, PRIYA, window, NOW);
  assert.equal(graph.calls.filter((c) => c.operationName === 'handover_linkedPullRequests').length, MAX_LINKED_LOOKUPS);
  assert.deepEqual(out.dataGaps, [`Linked pull requests were read for the first ${MAX_LINKED_LOOKUPS} open work items only.`]);
});

test('a full page of recent pages is not reported as a gap', async () => {
  const graph = fakeGraph({ handover_recentPages: () => connection([pageNode()], 'more') });
  const out = await personItems(graph, PRIYA, window, NOW);
  assert.deepEqual(out.dataGaps, []);
});

test('team members are merged across teams', async () => {
  const graph = fakeGraph({
    handover_teamMembers: ({ id }) => (id.endsWith('t1')
      ? [{ __typename: 'AtlassianUser', ...user(SAM, 'Sam Okafor') }, { __typename: 'AtlassianUser', ...user(BOT, 'deploy-bot') }]
      : [{ __typename: 'AtlassianUser', ...user(SAM, 'Sam Okafor') }, { __typename: 'AtlassianUser', ...user(LEE, 'Lee Chen') }]),
  });
  const teams = [{ id: 'ari:cloud:identity::team/t1', name: 'Payments' }, { id: 'ari:cloud:identity::team/t2', name: 'Platform' }];
  const { members, dataGaps } = await teamMembers(graph, teams);
  assert.deepEqual(members.get(SAM).teams, ['Payments', 'Platform']);
  assert.deepEqual(members.get(LEE).teams, ['Platform']);
  assert.equal(members.size, 3);
  assert.deepEqual(dataGaps, []);

  const lots = Array.from({ length: 7 }, (_, i) => ({ id: `ari:cloud:identity::team/x${i}`, name: `Team ${i}` }));
  const limited = await teamMembers(fakeGraph(), lots);
  assert.deepEqual(limited.dataGaps, []);
  assert.equal(limited.teamsRead, 5);
});

test("a candidate's open work is counted, and an unreadable count stays unknown", async () => {
  const done = { name: 'Done', statusCategory: { key: 'done' } };
  const graph = fakeGraph({ handover_assignedWork: [workNode({ key: 'A-1' }), workNode({ key: 'A-2', status: done }), workNode({ key: 'A-3' })] });
  assert.deepEqual(await openWorkCount(graph, SAM), { count: 2, capped: false });
  const full = fakeGraph({ handover_assignedWork: () => connection([workNode()], 'more') });
  assert.deepEqual(await openWorkCount(full, SAM), { count: 1, capped: true });
  assert.deepEqual(await openWorkCount(fakeGraph({ handover_assignedWork: () => json({}, 500) }), SAM), { count: null, capped: false });
});
