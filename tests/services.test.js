import test from 'node:test';
import assert from 'node:assert/strict';

import { buildHandover, candidatePool, savePlan, removePlan, currentPlans, issueCover, MAX_CANDIDATES } from '../src/services/handover.js';
import { AppError, resolvePerson, activePeople, findPerson, issueAssignee, isIssueKey } from '../src/services/people.js';
import { listSpaces, publishPage } from '../src/services/confluence.js';
import {
  NOW, PRIYA, SAM, LEE, NOOR, BOT, user, workNode, prNode, goalNode, teamNode, json, fakeGraph, fakeJira, fakeStore, route,
} from './fixtures.js';

const PEOPLE = {
  [PRIYA]: { name: 'Priya Nair' },
  [SAM]: { name: 'Sam Okafor' },
  [LEE]: { name: 'Lee Chen' },
  [NOOR]: { name: 'Noor Haddad', active: false },
  // A service account that Jira reports as an ordinary account: only its name gives it away.
  [BOT]: { name: 'deploy-bot' },
  '712020:abababab-6666-4666-8666-666666666666': { name: 'Abbott Lane' },
};
const member = (id, name) => ({ __typename: 'AtlassianUser', ...user(id, name) });
const done = { name: 'Done', statusCategory: { key: 'done' } };

function world({ graph = {}, plans = {}, people = PEOPLE } = {}) {
  const answers = {
    handover_assignedWork: ({ id }) => {
      if (id.endsWith(PRIYA)) return [workNode({ id: 'ari:issue/1', key: 'PAY-1', dueAt: '2026-12-10' }), workNode({ id: 'ari:issue/2', key: 'PAY-2', status: done })];
      if (id.endsWith(SAM)) return [workNode({ key: 'S-1' }), workNode({ key: 'S-2' }), workNode({ key: 'S-3' })];
      return [];
    },
    handover_reviewRequests: [prNode({ id: 'pr-9', url: 'https://git.example.com/pay/pull/9', title: 'Add refund webhook', author: user(SAM, 'Sam Okafor'), reviewers: [{ approvalStatus: 'UNAPPROVED', user: user(PRIYA, 'Priya Nair') }] })],
    handover_ownedGoalsAndProjects: [goalNode()],
    handover_teams: [teamNode('t1', 'Payments')],
    handover_teamMembers: [member(PRIYA, 'Priya Nair'), member(SAM, 'Sam Okafor'), member(LEE, 'Lee Chen'), member(NOOR, 'Noor Haddad'), member(BOT, 'deploy-bot')],
    ...graph,
  };
  const g = fakeGraph(answers);
  return { graph: g, jira: fakeJira(people), route, store: fakeStore(plans), confluence: { request: async () => json({ results: [] }) } };
}

const request = { personId: PRIYA, from: '2026-12-08', to: '2026-12-19' };

test('a handover is built from the graph, with bots and inactive accounts left out of the covers', async () => {
  const deps = world();
  const pack = await buildHandover(deps, request, NOW);
  assert.equal(pack.person.name, 'Priya Nair');
  assert.deepEqual(pack.candidates.map((c) => c.name), ['Lee Chen', 'Sam Okafor']);
  assert.deepEqual(pack.candidates.map((c) => c.openWork), [0, 3]);
  assert.equal(pack.counts.act, 2);
  assert.equal(pack.counts.watch, 1);
  // Sam wrote the pull request, so the review goes to Lee; Sam raised PAY-1.
  const review = pack.sections.find((s) => s.kind === 'review').items[0];
  assert.equal(review.cover.name, 'Lee Chen');
  const work = pack.sections.find((s) => s.kind === 'work').items[0];
  assert.equal(work.cover.name, 'Sam Okafor');
  assert.equal(work.why[0], 'Raised this work item');
  assert.deepEqual(pack.dataGaps, []);
});

test('the request is checked before anything is read', async () => {
  const deps = world();
  await assert.rejects(buildHandover(deps, { personId: 'not valid' }, NOW), /Choose the person/);
  await assert.rejects(buildHandover(deps, { personId: PRIYA, from: '2026-12-19', to: '2026-12-08' }, NOW), /before the first day/);
  assert.equal(deps.graph.calls.length, 0);
  await assert.rejects(buildHandover(world(), { personId: '712020:ffffffff-0000-4000-8000-000000000000' }, NOW), /not found on this site/);
});

test('when Jira cannot say who is active, the pack says so instead of guessing', async () => {
  const deps = world();
  const original = deps.jira.request;
  deps.jira.request = async (path) => (String(path).includes('/user/bulk') ? json({}, 500) : original(path));
  const pack = await buildHandover(deps, request, NOW);
  assert.equal(pack.candidates.length, 4);
  assert.ok(pack.dataGaps.some((g) => /could not confirm which teammates are active/.test(g)));
});

test('only the most closely linked candidates have their workload read', async () => {
  const crowd = Array.from({ length: 14 }, (_, i) => [`712020:00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, `Person ${String(i).padStart(2, '0')}`]);
  const people = { [PRIYA]: { name: 'Priya Nair' }, ...Object.fromEntries(crowd.map(([id, name]) => [id, { name }])) };
  const deps = world({ people, graph: { handover_teamMembers: crowd.map(([id, name]) => member(id, name)), handover_reviewRequests: [] } });
  const pack = await buildHandover(deps, request, NOW);
  assert.equal(pack.candidates.length, MAX_CANDIDATES);
  assert.ok(pack.dataGaps.some((g) => g.startsWith('14 possible covers were found; the 10 most closely linked were considered.')));
  const loadCalls = deps.graph.calls.filter((c) => c.operationName === 'handover_assignedWork' && !c.variables.id.endsWith(PRIYA));
  assert.equal(loadCalls.length, MAX_CANDIDATES);
});

test('the candidate pool puts people linked to the work ahead of plain teammates', () => {
  const members = new Map([[SAM, { id: SAM, name: 'Sam Okafor', teams: ['Payments', 'Payments'] }], [PRIYA, { id: PRIYA, name: 'Priya Nair', teams: ['Payments'] }]]);
  const items = [{ people: [{ id: NOOR, name: 'Noor Haddad', role: 'reporter' }, { id: null, name: 'octocat', role: 'reviewer' }, { id: PRIYA, name: 'Priya', role: 'reviewer' }] }];
  const pool = candidatePool(PRIYA, items, members);
  assert.deepEqual(pool.map((c) => [c.name, c.links, c.teams]), [['Noor Haddad', 1, []], ['Sam Okafor', 0, ['Payments']]]);
});

test('a plan is saved, shown as confirmed, and listed for everyone', async () => {
  const deps = world();
  const actor = { id: SAM, name: 'Sam Okafor' };
  const saved = await savePlan(deps, { person: { id: PRIYA, name: 'whatever the client sent' }, from: '2026-12-08', to: '2026-12-19', defaultCover: { id: LEE, name: 'Lee Chen' }, covers: { 'PAY-1': { id: SAM, name: 'Sam Okafor' } }, note: 'Back on the 21st.' }, actor, NOW);
  // The name comes from Jira, not from the request.
  assert.equal(saved.person.name, 'Priya Nair');
  assert.deepEqual(saved.createdBy, actor);
  assert.equal(saved.updatedAt, new Date(NOW).toISOString());

  const pack = await buildHandover(deps, request, NOW);
  assert.equal(pack.readiness, 'ready');
  assert.equal(pack.sections.find((s) => s.kind === 'work').items[0].coverSource, 'plan');

  const plans = await currentPlans(deps, NOW);
  assert.deepEqual(plans.map((p) => [p.person.name, p.status, p.defaultCover.name, p.itemsWithNamedCover]), [['Priya Nair', 'upcoming', 'Lee Chen', 1]]);
  assert.deepEqual(await currentPlans(deps, Date.UTC(2027, 0, 5)), []);
});

test('a plan can be changed by the person or by whoever saved it, and by nobody else', async () => {
  const deps = world();
  const input = { person: { id: PRIYA, name: 'Priya Nair' }, from: '2026-12-08', to: '2026-12-19' };
  await savePlan(deps, input, { id: SAM, name: 'Sam Okafor' }, NOW);
  await assert.rejects(savePlan(deps, input, { id: LEE, name: 'Lee Chen' }, NOW), /Sam Okafor already saved a plan for Priya Nair/);
  await assert.rejects(removePlan(deps, PRIYA, { id: LEE, name: 'Lee Chen' }), /Only the person the plan is about/);

  const updated = await savePlan(deps, { ...input, note: 'Changed by Priya' }, { id: PRIYA, name: 'Priya Nair' }, NOW);
  assert.equal(updated.createdBy.id, SAM);
  assert.equal(updated.updatedBy.id, PRIYA);
  assert.equal(await removePlan(deps, PRIYA, { id: PRIYA, name: 'Priya Nair' }), true);
  assert.equal(await removePlan(deps, PRIYA, { id: PRIYA, name: 'Priya Nair' }), false);

  // A plan that has ended no longer locks anyone out.
  const old = world({ plans: { [PRIYA]: { person: { id: PRIYA, name: 'Priya Nair' }, from: '2026-11-01', to: '2026-11-05', covers: {}, createdBy: { id: SAM, name: 'Sam' } } } });
  const fresh = await savePlan(old, input, { id: LEE, name: 'Lee Chen' }, NOW);
  assert.equal(fresh.createdBy.id, LEE);
});

test('an invalid plan is refused with every problem named', async () => {
  await assert.rejects(savePlan(world(), { person: { id: PRIYA }, from: 'x', defaultCover: { id: PRIYA, name: 'Priya' } }, { id: SAM, name: 'Sam' }, NOW), (error) => {
    assert.ok(error instanceof AppError);
    assert.match(error.message, /first day away must be a date/);
    assert.match(error.message, /cannot cover for themselves/);
    return true;
  });
});

test('an issue shows who covers it while its assignee is away', async () => {
  const plan = { person: { id: PRIYA, name: 'Priya Nair' }, from: '2026-12-01', to: '2026-12-19', defaultCover: { id: LEE, name: 'Lee Chen' }, covers: { 'PAY-1': { id: SAM, name: 'Sam Okafor' } }, note: 'Back on the 21st.' };
  const people = { ...PEOPLE, __issues: {
    'PAY-1': { summary: 'Rotate key', assignee: { accountId: PRIYA, displayName: 'Priya Nair' } },
    'PAY-2': { summary: 'Other', assignee: { accountId: PRIYA, displayName: 'Priya Nair' } },
    'PAY-3': { summary: 'Sam work', assignee: { accountId: SAM, displayName: 'Sam Okafor' } },
    'PAY-4': { summary: 'Nobody', assignee: null },
  } };
  const deps = world({ plans: { [PRIYA]: plan }, people });

  const named = await issueCover(deps, 'PAY-1', NOW);
  assert.equal(named.status, 'active');
  assert.equal(named.cover.name, 'Sam Okafor');
  assert.equal(named.coverIsNamedForThisIssue, true);
  const fallback = await issueCover(deps, 'PAY-2', NOW);
  assert.equal(fallback.cover.name, 'Lee Chen');
  assert.equal(fallback.coverIsNamedForThisIssue, false);
  assert.equal((await issueCover(deps, 'PAY-3', NOW)).status, 'none');
  assert.equal((await issueCover(deps, 'PAY-4', NOW)).status, 'unassigned');
  assert.equal((await issueCover(deps, 'PAY-1', Date.UTC(2027, 0, 5))).status, 'none');
  await assert.rejects(issueCover(deps, 'PAY-99', NOW), /was not found, or you do not have permission/);
  await assert.rejects(issueCover(deps, 'pay 1; drop', NOW), /Give a Jira issue key/);
});

test('a person is resolved from "me", an account id or a name, and an ambiguous name is not guessed', async () => {
  const deps = { jira: fakeJira({ ...PEOPLE, '712020:99999999-9999-4999-8999-999999999999': { name: 'Sam Oduya' } }), route };
  assert.equal((await resolvePerson(deps, '')).name, 'Priya Nair');
  assert.equal((await resolvePerson(deps, 'me')).name, 'Priya Nair');
  assert.equal((await resolvePerson(deps, LEE)).name, 'Lee Chen');
  assert.equal((await resolvePerson(deps, 'lee')).name, 'Lee Chen');
  assert.equal((await resolvePerson(deps, 'sam okafor')).name, 'Sam Okafor');
  await assert.rejects(resolvePerson(deps, 'Sam'), /"Sam" matches 2 people: Sam Okafor, Sam Oduya. Say which one/);
  await assert.rejects(resolvePerson(deps, 'Zed'), /Nobody called "Zed"/);
  // Bots and deactivated accounts are not people who go on leave.
  await assert.rejects(resolvePerson(deps, 'deploy-bot'), /Nobody called/);
  await assert.rejects(resolvePerson(deps, 'x'.repeat(121)), /too long/);
});

test('people lookups send encoded values and handle Jira errors', async () => {
  const jira = fakeJira(PEOPLE);
  const deps = { jira, route };
  await assert.rejects(resolvePerson(deps, 'a&b=c d'), /Nobody called/);
  assert.ok(jira.calls.at(-1).includes('query=a%26b%3Dc%20d'));
  assert.equal(await findPerson(deps, 'bad id'), null);
  assert.equal((await findPerson(deps, BOT)).isPerson, false);
  // A name that merely contains the letters is still a person.
  assert.equal((await findPerson(deps, '712020:abababab-6666-4666-8666-666666666666')).isPerson, true);
  const active = await activePeople(deps, [SAM, NOOR, BOT, 'bad id', SAM]);
  assert.deepEqual([...active.keys()], [SAM]);
  assert.equal((await activePeople(deps, [])).size, 0);
  assert.equal(isIssueKey('PAY-1'), true);
  assert.equal(isIssueKey('pay-1'), false);
  assert.equal(isIssueKey('PAY-0'), false);

  const denied = { jira: { request: async () => json({}, 403) }, route };
  await assert.rejects(issueAssignee(denied, 'PAY-1'), /do not have permission/);
  const limited = { jira: { request: async () => json({}, 429) }, route };
  await assert.rejects(issueAssignee(limited, 'PAY-1'), /rate-limiting/);
  const consent = Object.assign(new Error('needs auth'), { status: 'NEEDS_AUTHENTICATION_ERR' });
  await assert.rejects(issueAssignee({ jira: { request: async () => { throw consent; } }, route }, 'PAY-1'), /needs auth/);
});

test('Confluence spaces are optional and a page is published once per title', async () => {
  assert.deepEqual(await listSpaces({ confluence: { request: async () => json({}, 404) }, route }), { available: false, spaces: [] });
  assert.deepEqual(await listSpaces({ confluence: { request: async () => { throw new Error('no confluence'); } }, route }), { available: false, spaces: [] });
  const spaces = await listSpaces({ confluence: { request: async () => json({ results: [{ id: 42, key: 'TEAM', name: 'Team' }] }) }, route });
  assert.deepEqual(spaces, { available: true, spaces: [{ id: '42', key: 'TEAM', name: 'Team' }] });

  const sent = [];
  const confluence = {
    request: async (path, options) => {
      const body = JSON.parse(options.body);
      sent.push(body);
      if (sent.length === 1) return { ok: false, status: 400, text: async () => 'A page with this title already exists', json: async () => ({}) };
      return json({ id: 77, title: body.title, _links: { base: 'https://example.atlassian.net/wiki', webui: '/spaces/TEAM/pages/77' } });
    },
  };
  const page = await publishPage({ confluence, route }, { spaceId: '42', title: 'Handover: Priya', body: '<p>x</p>' });
  assert.equal(sent.length, 2);
  assert.match(sent[1].title, /^Handover: Priya \(\d{4}Z\)$/);
  assert.equal(page.url, 'https://example.atlassian.net/wiki/spaces/TEAM/pages/77');
  assert.equal(sent[0].body.representation, 'storage');

  const refuse = (status) => ({ confluence: { request: async () => ({ ok: false, status, text: async () => 'no', json: async () => ({}) }) }, route });
  await assert.rejects(publishPage(refuse(403), { spaceId: '42', title: 't', body: 'b' }), /do not have permission to create pages/);
  await assert.rejects(publishPage(refuse(404), { spaceId: '42', title: 't', body: 'b' }), /space was not found/);
  await assert.rejects(publishPage(refuse(400), { spaceId: '42', title: 't', body: 'b' }), /rejected the handover page/);
  await assert.rejects(publishPage(refuse(500), { spaceId: '42', title: 't', body: 'b' }), /HTTP 500/);
});
