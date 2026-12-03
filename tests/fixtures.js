/** Shared test data: one person (Priya) going away, her teammates, and a fake Teamwork Graph. */

export const NOW = Date.UTC(2026, 11, 3, 10, 0, 0);
export const CLOUD = 'a436116f-02ce-4520-8fbb-7301462a1674';

export const PRIYA = '712020:aaaaaaaa-1111-4111-8111-111111111111';
export const SAM = '712020:bbbbbbbb-2222-4222-8222-222222222222';
export const LEE = '712020:cccccccc-3333-4333-8333-333333333333';
export const NOOR = '712020:dddddddd-4444-4444-8444-444444444444';
export const BOT = '712020:eeeeeeee-5555-4555-8555-555555555555';

export const user = (accountId, name) => ({ id: `ari:cloud:identity::user/${accountId}`, accountId, name });
export const external = (name) => ({ id: `ari:cloud:graph::user/ext-${name}`, name });

export const workNode = (over = {}) => ({
  __typename: 'JiraWorkItem',
  id: `ari:cloud:jira:${CLOUD}:issue/10001`,
  key: 'PAY-1',
  summary: 'Rotate the gateway signing key',
  webUrl: 'https://example.atlassian.net/browse/PAY-1',
  dueAt: null,
  createdAt: '2026-11-20T09:00:00Z',
  resolvedAt: null,
  reporter: user(SAM, 'Sam Okafor'),
  status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
  ...over,
});

export const prNode = (over = {}) => ({
  __typename: 'ExternalPullRequest',
  id: 'ari:cloud:graph::pull-request/7',
  displayId: '7',
  title: 'Raise the retry limit',
  url: 'https://git.example.com/pay/pull/7',
  status: 'OPEN',
  createdAt: '2026-12-01T10:00:00Z',
  lastUpdatedAt: '2026-12-02T10:00:00Z',
  author: user(PRIYA, 'Priya Nair'),
  reviewers: [],
  provider: { name: 'GitHub' },
  ...over,
});

export const goalNode = (over = {}) => ({
  __typename: 'AtlassianGoal', id: 'ari:cloud:townsquare::goal/1', key: 'GOAL-1', name: 'Cut failed payments by half',
  url: 'https://home.atlassian.com/goal/GOAL-1', archived: false, dueDateStartedAt: null, dueDateEndedAt: null, updatedAt: '2026-11-28T00:00:00Z', ...over,
});

export const projectNode = (over = {}) => ({
  __typename: 'AtlassianProject', id: 'ari:cloud:townsquare::project/1', key: 'PROJ-1', name: 'Gateway migration',
  url: 'https://home.atlassian.com/project/PROJ-1', archived: false, state: 'ON_TRACK', dueDateStartedAt: null, dueDateEndedAt: null, lastUpdatedAt: '2026-11-28T00:00:00Z', ...over,
});

export const pageNode = (over = {}) => ({
  __typename: 'ConfluencePage', id: 'ari:cloud:confluence::page/55', pageId: '55', title: 'Gateway runbook', status: 'CURRENT',
  webUrl: 'https://example.atlassian.net/wiki/spaces/PAY/pages/55', createdAt: '2026-11-10T00:00:00Z', lastUpdatedAt: '2026-11-30T00:00:00Z', ...over,
});

export const meetingNode = (over = {}) => ({
  __typename: 'ExternalCalendarEvent', id: 'ari:cloud:graph::calendar-event/9', displayName: 'Payments weekly', url: 'https://calendar.example.com/e/9',
  startedAt: '2026-12-10T10:00:00Z', lastUpdatedAt: '2026-11-01T00:00:00Z', recurringEvent: true, attendeeCount: 4,
  creator: user(PRIYA, 'Priya Nair'),
  attendees: [{ rsvpStatus: 'ACCEPTED', user: user(PRIYA, 'Priya Nair') }, { rsvpStatus: 'ACCEPTED', user: user(SAM, 'Sam Okafor') }, { rsvpStatus: 'DECLINED', user: user(LEE, 'Lee Chen') }],
  ...over,
});

export const teamNode = (id, displayName) => ({ __typename: 'AtlassianTeam', id: `ari:cloud:identity::team/${id}`, displayName });

export const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
export const connection = (nodes, more = null) => json({ data: { result: { edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage: Boolean(more), endCursor: more } } } });

/**
 * A fake graph. `answers` maps an operation name to nodes, or to a function
 * (variables) => Response | nodes. Unlisted operations return an empty list.
 */
export function fakeGraph(answers = {}) {
  const calls = [];
  return {
    calls,
    // No waiting between retries in tests.
    retryDelays: [0, 0],
    cloudId: () => CLOUD,
    request: async (query, variables, operationName) => {
      calls.push({ query, variables, operationName });
      const answer = answers[operationName];
      const value = typeof answer === 'function' ? await answer(variables) : answer;
      if (value === undefined) return connection([]);
      return Array.isArray(value) ? connection(value) : value;
    },
  };
}

/** A fake Jira that knows a few users. */
export function fakeJira(users = {}) {
  const calls = [];
  const list = Object.entries(users).map(([accountId, u]) => ({ accountId, displayName: u.name, accountType: u.type ?? 'atlassian', active: u.active ?? true }));
  return {
    calls,
    request: async (path) => {
      const url = String(path);
      calls.push(url);
      if (url.startsWith('/rest/api/3/myself')) return json(list[0]);
      if (url.startsWith('/rest/api/3/user/bulk')) {
        const ids = new URLSearchParams(url.split('?')[1]).getAll('accountId');
        return json({ values: list.filter((u) => ids.includes(u.accountId)) });
      }
      if (url.startsWith('/rest/api/3/user/search')) {
        const q = new URLSearchParams(url.split('?')[1]).get('query').toLowerCase();
        return json(list.filter((u) => u.displayName.toLowerCase().includes(q)));
      }
      if (url.startsWith('/rest/api/3/user?')) {
        const id = new URLSearchParams(url.split('?')[1]).get('accountId');
        const found = list.find((u) => u.accountId === id);
        return found ? json(found) : json({}, 404);
      }
      const issue = /^\/rest\/api\/3\/issue\/([A-Z0-9-]+)/.exec(url);
      if (issue) {
        const data = users.__issues?.[issue[1]];
        return data ? json({ key: issue[1], fields: data }) : json({}, 404);
      }
      return json({}, 404);
    },
  };
}

/** `route` as Forge provides it: values are URL-encoded, URLSearchParams pass through. */
export function route(strings, ...values) {
  return strings.reduce((out, part, i) => {
    if (i >= values.length) return out + part;
    const v = values[i];
    return out + part + (v instanceof URLSearchParams ? v.toString() : encodeURIComponent(String(v)));
  }, '');
}

export function fakeStore(initial = {}) {
  const plans = new Map(Object.entries(initial));
  return {
    plans,
    getPlan: async (id) => plans.get(id) ?? null,
    setPlan: async (id, plan) => void plans.set(id, plan),
    deletePlan: async (id) => void plans.delete(id),
    listPlans: async () => [...plans.values()],
  };
}
