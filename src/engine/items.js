/**
 * Turns Teamwork Graph nodes into one shape, an "item": something a person
 * has in flight that someone else may have to pick up.
 *
 *   { kind, ref, title, url, status, state, dueAt, startAt, updatedAt, people, ... }
 *
 * `ref` identifies the item across reads (a saved plan names items by it).
 * `people` are the other people the graph links to the item, each with the
 * role that makes them a possible cover.
 */

import { toMs } from './dates.js';

export const KINDS = ['review', 'work', 'pullRequest', 'goal', 'project', 'meeting', 'page'];

const USER_ARI = /^ari:cloud:identity::user\/([0-9a-zA-Z:_-]{1,128})$/;

export const userAri = (accountId) => `ari:cloud:identity::user/${accountId}`;

export function isAccountId(value) {
  return typeof value === 'string' && /^[0-9a-zA-Z:_-]{5,128}$/.test(value);
}

/** A graph user -> { id, name }. `id` is an Atlassian account id, or null for a third-party user. */
export function personFrom(user) {
  if (!user || typeof user !== 'object') return null;
  const fromAri = USER_ARI.exec(String(user.id ?? ''))?.[1] ?? null;
  const id = isAccountId(user.accountId) ? user.accountId : fromAri;
  const name = typeof user.name === 'string' && user.name.trim() ? user.name.trim() : null;
  return id || name ? { id, name: name ?? 'Unnamed user' } : null;
}

const http = (value) => (typeof value === 'string' && /^https?:\/\//i.test(value) ? value : null);
const text = (value, max = 255) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

function withRole(user, role) {
  const person = personFrom(user);
  return person ? { ...person, role } : null;
}

const WORK_STATE = { new: 'todo', indeterminate: 'doing', done: 'done' };

export function workItemFrom(node) {
  if (!node?.key) return null;
  return {
    kind: 'work',
    ref: String(node.key),
    title: text(node.summary) || String(node.key),
    url: http(node.webUrl),
    type: text(node.issueType?.name, 60) || null,
    status: text(node.status?.name, 60) || 'Unknown',
    // An unknown category is treated as open: hiding live work is the worse mistake.
    state: WORK_STATE[String(node.status?.statusCategory?.key ?? '').toLowerCase()] ?? (node.resolvedAt ? 'done' : 'todo'),
    dueAt: toMs(node.dueAt),
    updatedAt: toMs(node.createdAt),
    people: [withRole(node.reporter, 'reporter')].filter(Boolean),
  };
}

function reviewersOf(node) {
  return (Array.isArray(node.reviewers) ? node.reviewers : [])
    .map((r) => {
      const person = personFrom(r?.user);
      return person ? { ...person, approval: String(r?.approvalStatus ?? 'UNAPPROVED').toUpperCase() } : null;
    })
    .filter(Boolean);
}

const PR_STATE = { OPEN: 'open', DRAFT: 'draft', MERGED: 'done', DECLINED: 'done' };

function pullRequestBase(node) {
  const status = String(node.status ?? 'UNKNOWN').toUpperCase();
  const number = node.displayId ?? node.pullRequestId ?? null;
  return {
    ref: http(node.url) ?? String(node.id),
    title: text(node.title) || text(node.displayName) || `Pull request ${number ?? ''}`.trim(),
    url: http(node.url),
    status: status.charAt(0) + status.slice(1).toLowerCase(),
    state: PR_STATE[status] ?? 'open',
    dueAt: null,
    updatedAt: toMs(node.lastUpdatedAt) ?? toMs(node.createdAt),
    provider: text(node.provider?.name, 60) || null,
    reviewers: reviewersOf(node),
  };
}

/** A pull request the person wrote. The reviewers already know the change. */
export function authoredPullRequestFrom(node) {
  if (!node?.id) return null;
  const base = pullRequestBase(node);
  return {
    kind: 'pullRequest',
    ...base,
    people: base.reviewers.map((r) => ({ id: r.id, name: r.name, role: 'reviewer' })),
  };
}

/**
 * A pull request the person was asked to review. The author is the one
 * waiting; the other reviewers are the natural cover.
 */
export function reviewRequestFrom(node, personId) {
  if (!node?.id) return null;
  const base = pullRequestBase(node);
  const mine = base.reviewers.find((r) => r.id && r.id === personId) ?? null;
  const author = withRole(node.author, 'author');
  // Their own pull request is not a review someone is waiting on.
  if (author?.id && author.id === personId) return null;
  return {
    kind: 'review',
    ...base,
    ref: `review:${base.ref}`,
    // The graph says the person reviewed it but not always how; no verdict means still owed.
    myApproval: mine?.approval ?? 'UNAPPROVED',
    otherReviewers: base.reviewers.filter((r) => r !== mine).length,
    people: [author, ...base.reviewers.filter((r) => r !== mine).map((r) => ({ id: r.id, name: r.name, role: 'co-reviewer' }))].filter(Boolean),
  };
}

export function goalFrom(node) {
  if (!node?.id) return null;
  return {
    kind: 'goal',
    ref: String(node.key ?? node.id),
    title: text(node.name) || 'Untitled goal',
    url: http(node.url),
    status: node.archived ? 'Archived' : 'Active',
    state: node.archived ? 'done' : 'open',
    dueAt: toMs(node.dueDateEndedAt) ?? toMs(node.dueDateStartedAt),
    updatedAt: toMs(node.updatedAt),
    people: [],
  };
}

const PROJECT_STATE = {
  ON_TRACK: ['On track', 'open'],
  AT_RISK: ['At risk', 'risk'],
  OFF_TRACK: ['Off track', 'risk'],
  PENDING: ['Pending', 'open'],
  PAUSED: ['Paused', 'paused'],
  DONE: ['Done', 'done'],
  CANCELLED: ['Cancelled', 'done'],
  ARCHIVED: ['Archived', 'done'],
};

export function projectFrom(node) {
  if (!node?.id) return null;
  const [status, state] = PROJECT_STATE[String(node.state ?? '').toUpperCase()] ?? ['Active', 'open'];
  return {
    kind: 'project',
    ref: String(node.key ?? node.id),
    title: text(node.name) || 'Untitled project',
    url: http(node.url),
    status: node.archived ? 'Archived' : status,
    state: node.archived ? 'done' : state,
    dueAt: toMs(node.dueDateEndedAt) ?? toMs(node.dueDateStartedAt),
    updatedAt: toMs(node.lastUpdatedAt),
    people: [],
  };
}

export function pageFrom(node) {
  if (!node?.id) return null;
  const status = String(node.status ?? 'CURRENT').toUpperCase();
  return {
    kind: 'page',
    ref: String(node.pageId ?? node.id),
    title: text(node.title) || 'Untitled page',
    url: http(node.webUrl),
    status: status === 'CURRENT' ? 'Published' : status.charAt(0) + status.slice(1).toLowerCase(),
    state: status === 'CURRENT' ? 'open' : 'done',
    dueAt: null,
    updatedAt: toMs(node.lastUpdatedAt) ?? toMs(node.createdAt),
    space: text(node.space?.name, 120) || null,
    people: [withRole(node.lastEditor, 'last editor')].filter(Boolean),
  };
}

/** A calendar event. Only the ones the person organises need a cover. */
export function meetingFrom(node, personId) {
  if (!node?.id) return null;
  const creator = personFrom(node.creator);
  const attendees = (Array.isArray(node.attendees) ? node.attendees : [])
    .filter((a) => String(a?.rsvpStatus ?? '').toUpperCase() !== 'DECLINED')
    .map((a) => withRole(a?.user, 'attendee'))
    .filter((p) => p && p.id !== personId);
  return {
    kind: 'meeting',
    ref: String(node.id),
    title: text(node.displayName) || 'Untitled meeting',
    url: http(node.url),
    status: node.recurringEvent ? 'Recurring' : 'One-off',
    state: 'open',
    dueAt: null,
    startAt: toMs(node.startedAt),
    updatedAt: toMs(node.lastUpdatedAt),
    organiser: Boolean(creator?.id) && creator.id === personId,
    attendeeCount: Number.isInteger(node.attendeeCount) ? node.attendeeCount : attendees.length + 1,
    people: attendees.slice(0, 20),
  };
}

/** Keep the first item for each ref; the graph can return one object down two paths. */
export function uniqueByRef(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (!item || seen.has(item.ref)) return false;
    seen.add(item.ref);
    return true;
  });
}
