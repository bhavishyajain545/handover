/**
 * Everything Handover knows comes from here: the Atlassian Teamwork Graph,
 * read through its curated queries.
 *
 * One person is the starting point. From them the graph is walked to their
 * work items, the pull requests on those work items, the pull requests they
 * wrote or owe a review on, the goals and projects they own, the pages they
 * wrote, the meetings they organise, their teams, and each teammate's own
 * open work.
 *
 * `graph` = { request(query, variables, operationName) -> Response, cloudId() -> string|null }.
 * The graph answers only as the current user, and returns only what that
 * user may see. A read that fails becomes a data gap in the pack, never a
 * silent empty list.
 */

import {
  authoredPullRequestFrom, goalFrom, meetingFrom, pageFrom, personFrom, projectFrom, reviewRequestFrom, userAri, workItemFrom,
} from '../engine/items.js';
import { lookAheadDuration } from '../engine/dates.js';

export const PAGE = 25; // the API's maximum page size
const MAX_PAGES = 4;
/** Open work items whose linked pull requests are read. */
export const MAX_LINKED_LOOKUPS = 8;
export const MAX_TEAMS = 5;

/**
 * Forge raises this from asUser() calls when the user has not yet allowed the
 * app to act for them. It must reach the platform untouched: that is what
 * makes Jira show the "Allow access" prompt.
 */
export function rethrowIfConsentNeeded(error) {
  if (error?.name === 'NEEDS_AUTHENTICATION_ERR' || error?.status === 'NEEDS_AUTHENTICATION_ERR') throw error;
}

const USER = 'id name ... on AtlassianUser { accountId }';
const PAGE_INFO = 'pageInfo { hasNextPage endCursor }';
const PULL_REQUEST = `... on ExternalPullRequest {
  id displayId title url status createdAt lastUpdatedAt
  author { ${USER} }
  reviewers { approvalStatus user { ${USER} } }
  provider { name }
}`;
const WORK_ITEM = `... on JiraWorkItem {
  id key summary webUrl dueAt createdAt resolvedAt
  reporter { ${USER} }
  status { name statusCategory { key } }
}`;

/**
 * Each read is its own operation, so one failing does not empty the others.
 * Operation names must look like company_operation or the API rejects them.
 */
export const READS = {
  work: {
    label: 'Assigned work items',
    operation: 'handover_assignedWork',
    query: `query handover_assignedWork($id: ID!, $after: String) {
  result: atlassianUserAssignedJiraWorkItems(userId: $id, first: ${PAGE}, after: $after) { edges { node { __typename ${WORK_ITEM} } } ${PAGE_INFO} }
}`,
  },
  authored: {
    label: 'Pull requests they wrote',
    operation: 'handover_authoredPullRequests',
    query: `query handover_authoredPullRequests($id: ID!, $after: String) {
  result: atlassianUserPullRequests(userId: $id, roles: [CREATED], since: "P90D", first: ${PAGE}, after: $after) { edges { node { __typename ${PULL_REQUEST} } } ${PAGE_INFO} }
}`,
  },
  reviewing: {
    label: 'Pull requests they review',
    operation: 'handover_reviewRequests',
    query: `query handover_reviewRequests($id: ID!, $after: String) {
  result: atlassianUserPullRequests(userId: $id, roles: [REVIEWED], since: "P90D", first: ${PAGE}, after: $after) { edges { node { __typename ${PULL_REQUEST} } } ${PAGE_INFO} }
}`,
  },
  owned: {
    label: 'Goals and projects they own',
    operation: 'handover_ownedGoalsAndProjects',
    query: `query handover_ownedGoalsAndProjects($id: ID!, $after: String) {
  result: atlassianUserGoalsAndProjects(userId: $id, roles: [OWNS], first: ${PAGE}, after: $after) { edges { node { __typename
    ... on AtlassianGoal { id key name url archived dueDateStartedAt dueDateEndedAt updatedAt }
    ... on AtlassianProject { id key name url archived state dueDateStartedAt dueDateEndedAt lastUpdatedAt }
  } } ${PAGE_INFO} }
}`,
  },
  pages: {
    label: 'Pages they wrote (last 90 days)',
    operation: 'handover_recentPages',
    query: `query handover_recentPages($id: ID!, $after: String) {
  result: atlassianUserContent(userId: $id, roles: [CREATED], since: "P90D", first: ${PAGE}, after: $after) { edges { node { __typename
    ... on ConfluencePage { id pageId title status webUrl createdAt lastUpdatedAt }
  } } ${PAGE_INFO} }
}`,
  },
  meetings: {
    label: 'Calendar events',
    operation: 'handover_calendarEvents',
    query: `query handover_calendarEvents($id: ID!, $after: String, $window: String!) {
  result: atlassianUserLinkedExternalCalendarEvents(userId: $id, window: $window, first: ${PAGE}, after: $after) { edges { node { __typename
    ... on ExternalCalendarEvent { id displayName url startedAt lastUpdatedAt recurringEvent attendeeCount creator { ${USER} } attendees { rsvpStatus user { ${USER} } } }
  } } ${PAGE_INFO} }
}`,
  },
  teams: {
    label: 'Teams',
    operation: 'handover_teams',
    query: `query handover_teams($id: ID!, $after: String) {
  result: atlassianUserInTeams(userId: $id, first: ${PAGE}, after: $after) { edges { node { __typename ... on AtlassianTeam { id displayName } } } ${PAGE_INFO} }
}`,
  },
  members: {
    label: 'Team members',
    operation: 'handover_teamMembers',
    query: `query handover_teamMembers($id: ID!, $after: String) {
  result: atlassianTeamMembers(teamAri: $id, first: ${PAGE}, after: $after) { edges { node { __typename ... on AtlassianUser { id accountId name } } } ${PAGE_INFO} }
}`,
  },
  linked: {
    label: 'Pull requests linked to their work',
    operation: 'handover_linkedPullRequests',
    query: `query handover_linkedPullRequests($id: ID!, $after: String) {
  result: jiraWorkItemLinkedExternalPullRequests(id: $id, first: ${PAGE}, after: $after) { edges { node { __typename ${PULL_REQUEST} } } ${PAGE_INFO} }
}`,
  },
};

/** Waits between attempts at one page. The graph sheds load under bursts; a short wait usually clears it. */
export const RETRY_DELAYS_MS = [500, 1500, 3000];
/** Reads sent at once in the fan-out steps (linked pull requests, team members, candidate workloads). */
export const BATCH = 3;

const sleep = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

/** One page, tried up to four times. @returns {Promise<{connection: object} | {gap: string}>} */
async function readPage(graph, spec, variables) {
  const delays = graph.retryDelays ?? RETRY_DELAYS_MS;
  let gap = `${spec.label} could not be read from the Teamwork Graph.`;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    // Jitter, so reads that failed together do not all come back at the same instant.
    if (attempt > 0) await sleep(delays[attempt - 1] > 0 ? delays[attempt - 1] + Math.floor(Math.random() * 300) : 0);
    try {
      const response = await graph.request(spec.query, variables, spec.operation);
      if (!response?.ok) {
        gap = `${spec.label} could not be read from the Teamwork Graph (HTTP ${response?.status ?? 'error'}).`;
        continue;
      }
      const body = await response.json();
      // The API reports failures inside a successful response.
      if (body?.data?.result) return { connection: body.data.result };
      gap = `${spec.label} could not be read from the Teamwork Graph.`;
    } catch (error) {
      rethrowIfConsentNeeded(error);
      gap = `${spec.label} could not be read from the Teamwork Graph.`;
    }
  }
  // Which read failed and how, for the app logs. No item content is logged.
  console.warn(`Teamwork Graph read failed after ${delays.length + 1} attempts: ${spec.operation}: ${gap}`);
  return { gap };
}

/**
 * Read one connection, following pages.
 * @returns {Promise<{nodes: object[], read: boolean, truncated: boolean, gap: string|null}>}
 */
export async function readConnection(graph, name, id, { extra = {}, maxPages = MAX_PAGES } = {}) {
  const spec = READS[name];
  const out = { nodes: [], read: false, truncated: false, gap: null };
  if (!graph?.request || !spec) return out;
  let after = null;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await readPage(graph, spec, { id, after, ...extra });
    if (!result.connection) {
      out.gap = result.gap;
      return out;
    }
    const { connection } = result;
    out.read = true;
    for (const edge of connection.edges ?? []) if (edge?.node) out.nodes.push(edge.node);
    const more = connection.pageInfo?.hasNextPage === true && Boolean(connection.pageInfo.endCursor);
    if (!more) return out;
    after = connection.pageInfo.endCursor;
  }
  out.truncated = true;
  out.gap = `${spec.label}: only the first ${PAGE * maxPages} were read.`;
  return out;
}

/** Run `task` over `items`, a few at a time, keeping order. */
export async function inBatches(items, task, size = BATCH) {
  const results = [];
  for (let i = 0; i < items.length; i += size) {
    results.push(...(await Promise.all(items.slice(i, i + size).map(task))));
  }
  return results;
}

const ofType = (nodes, type) => nodes.filter((n) => n.__typename === type);

export function workItemAri(cloudId, issueId) {
  if (!/^[0-9a-f-]{8,64}$/i.test(String(cloudId ?? '')) || !/^\d{1,20}$/.test(String(issueId ?? ''))) return null;
  return `ari:cloud:jira:${cloudId}:issue/${issueId}`;
}

/**
 * Everything the person has in flight, as normalised items.
 *
 * @returns {Promise<{items: object[], teams: {id: string, name: string}[], sources: object[], dataGaps: string[]}>}
 */
export async function personItems(graph, personId, window, now = Date.now()) {
  const id = userAri(personId);
  // A few at a time: the graph turns requests away when one user sends many at once.
  const [work, authored, reviewing, owned, pages, meetings, teams] = await inBatches(
    [
      () => readConnection(graph, 'work', id),
      () => readConnection(graph, 'authored', id),
      () => readConnection(graph, 'reviewing', id),
      () => readConnection(graph, 'owned', id),
      () => readConnection(graph, 'pages', id, { maxPages: 1 }),
      () => readConnection(graph, 'meetings', id, { extra: { window: lookAheadDuration(window, now) }, maxPages: 2 }),
      () => readConnection(graph, 'teams', id, { maxPages: 1 }),
    ],
    (read) => read(),
  );

  const workNodes = ofType(work.nodes, 'JiraWorkItem');
  const workItems = workNodes.map(workItemFrom).filter(Boolean);

  // Second hop: the pull requests on the person's open work. Code hosts often
  // do not say which Atlassian account wrote a pull request, so the link
  // through the work item is the reliable path to it.
  const open = workNodes.filter((node, i) => workItems[i] && workItems[i].state !== 'done' && node.id).slice(0, MAX_LINKED_LOOKUPS);
  const linked = await inBatches(open, (node) => readConnection(graph, 'linked', String(node.id), { maxPages: 1 }));
  const linkedItems = linked.flatMap((result, i) =>
    ofType(result.nodes, 'ExternalPullRequest').map((node) => {
      const item = authoredPullRequestFrom(node);
      return item ? { ...item, linkedTo: open[i].key ?? null } : null;
    }),
  );
  const linkedRead = linked.some((r) => r.read) || open.length === 0;

  const items = [
    ...ofType(reviewing.nodes, 'ExternalPullRequest').map((n) => reviewRequestFrom(n, personId)),
    ...workItems,
    ...ofType(authored.nodes, 'ExternalPullRequest').map(authoredPullRequestFrom),
    ...linkedItems,
    ...ofType(owned.nodes, 'AtlassianGoal').map(goalFrom),
    ...ofType(owned.nodes, 'AtlassianProject').map(projectFrom),
    ...ofType(meetings.nodes, 'ExternalCalendarEvent').map((n) => meetingFrom(n, personId)),
    ...ofType(pages.nodes, 'ConfluencePage').map(pageFrom),
  ].filter(Boolean);

  const source = (key, result, count) => ({ id: key, label: READS[key].label, read: result.read, count });
  const sources = [
    source('work', work, workNodes.length),
    source('linked', { read: linkedRead && work.read }, linkedItems.length),
    source('authored', authored, ofType(authored.nodes, 'ExternalPullRequest').length),
    source('reviewing', reviewing, ofType(reviewing.nodes, 'ExternalPullRequest').length),
    source('owned', owned, owned.nodes.length),
    source('meetings', meetings, ofType(meetings.nodes, 'ExternalCalendarEvent').length),
    source('pages', pages, ofType(pages.nodes, 'ConfluencePage').length),
    source('teams', teams, ofType(teams.nodes, 'AtlassianTeam').length),
  ];

  const linkedGaps = [...new Set(linked.map((r) => r.gap).filter(Boolean))];
  const skipped = workItems.filter((w) => w.state !== 'done').length - open.length;
  const dataGaps = [work, authored, reviewing, owned, meetings, teams].map((r) => r.gap).filter(Boolean);
  // A full first page of recent pages is expected; it is the newest 25 by design.
  if (pages.gap && !pages.truncated) dataGaps.push(pages.gap);
  dataGaps.push(...linkedGaps);
  if (skipped > 0) dataGaps.push(`Linked pull requests were read for the first ${open.length} open work items only.`);

  return {
    items,
    teams: ofType(teams.nodes, 'AtlassianTeam').filter((t) => t.id).map((t) => ({ id: String(t.id), name: t.displayName ?? 'Unnamed team' })),
    sources,
    dataGaps,
  };
}

/** The people in the person's teams. @returns {Promise<{members: Map<string, {id, name, teams: string[]}>, dataGaps: string[]}>} */
export async function teamMembers(graph, teams) {
  const chosen = teams.slice(0, MAX_TEAMS);
  const results = await inBatches(chosen, (team) => readConnection(graph, 'members', team.id, { maxPages: 2 }));
  const members = new Map();
  results.forEach((result, i) => {
    for (const node of ofType(result.nodes, 'AtlassianUser')) {
      const person = personFrom(node);
      if (!person?.id) continue;
      const entry = members.get(person.id) ?? { ...person, teams: [] };
      entry.teams.push(chosen[i].name);
      members.set(person.id, entry);
    }
  });
  const dataGaps = [...new Set(results.map((r) => (r.gap && !r.truncated ? r.gap : null)).filter(Boolean))];
  // Reading five teams is a chosen limit, not a failure; it is stated with the counts, not as a warning.
  return { members, dataGaps, teamsRead: chosen.length };
}

/** How much open work a possible cover already has. `capped` means "at least this many". */
export async function openWorkCount(graph, accountId) {
  const result = await readConnection(graph, 'work', userAri(accountId), { maxPages: 1 });
  if (!result.read) return { count: null, capped: false };
  const open = ofType(result.nodes, 'JiraWorkItem').map(workItemFrom).filter((w) => w && w.state !== 'done').length;
  return { count: open, capped: result.truncated };
}
