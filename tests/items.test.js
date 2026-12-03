import test from 'node:test';
import assert from 'node:assert/strict';

import {
  personFrom, isAccountId, userAri, workItemFrom, authoredPullRequestFrom, reviewRequestFrom, goalFrom, projectFrom, pageFrom, meetingFrom, uniqueByRef,
} from '../src/engine/items.js';
import { PRIYA, SAM, LEE, user, external, workNode, prNode, goalNode, projectNode, pageNode, meetingNode } from './fixtures.js';

test('a person is identified by Atlassian account id, from the field or the ARI', () => {
  assert.deepEqual(personFrom(user(SAM, 'Sam Okafor')), { id: SAM, name: 'Sam Okafor' });
  assert.deepEqual(personFrom({ id: `ari:cloud:identity::user/${SAM}`, name: 'Sam' }), { id: SAM, name: 'Sam' });
  assert.deepEqual(personFrom(external('octocat')), { id: null, name: 'octocat' });
  assert.equal(personFrom(null), null);
  assert.equal(personFrom({}), null);
  assert.equal(isAccountId(PRIYA), true);
  assert.equal(isAccountId('a b'), false);
  assert.equal(isAccountId('x" OR 1=1'), false);
  assert.equal(userAri(PRIYA), `ari:cloud:identity::user/${PRIYA}`);
});

test('a work item keeps its state, due date and reporter', () => {
  const item = workItemFrom(workNode({ dueAt: '2026-12-10' }));
  assert.equal(item.kind, 'work');
  assert.equal(item.ref, 'PAY-1');
  assert.equal(item.state, 'doing');
  assert.equal(item.dueAt, Date.UTC(2026, 11, 10));
  assert.deepEqual(item.people, [{ id: SAM, name: 'Sam Okafor', role: 'reporter' }]);
  assert.equal(workItemFrom(workNode({ status: { name: 'Done', statusCategory: { key: 'done' } } })).state, 'done');
  assert.equal(workItemFrom(workNode({ status: { name: 'Backlog', statusCategory: { key: 'new' } } })).state, 'todo');
  // An unknown status is open unless Jira says it was resolved.
  assert.equal(workItemFrom(workNode({ status: null })).state, 'todo');
  assert.equal(workItemFrom(workNode({ status: null, resolvedAt: '2026-12-01T00:00:00Z' })).state, 'done');
  assert.equal(workItemFrom({ summary: 'no key' }), null);
});

test('unsafe links are dropped and long text is cut', () => {
  const item = workItemFrom(workNode({ webUrl: 'javascript:alert(1)', summary: `  a\n\n  b ${'x'.repeat(400)}` }));
  assert.equal(item.url, null);
  assert.ok(item.title.startsWith('a b x'));
  assert.equal(item.title.length, 255);
});

test('a pull request they wrote lists its reviewers as possible covers', () => {
  const item = authoredPullRequestFrom(prNode({ reviewers: [{ approvalStatus: 'APPROVED', user: user(SAM, 'Sam Okafor') }, { approvalStatus: 'UNAPPROVED', user: external('octocat') }] }));
  assert.equal(item.kind, 'pullRequest');
  assert.equal(item.state, 'open');
  assert.equal(item.ref, 'https://git.example.com/pay/pull/7');
  assert.deepEqual(item.reviewers.map((r) => [r.name, r.approval]), [['Sam Okafor', 'APPROVED'], ['octocat', 'UNAPPROVED']]);
  assert.deepEqual(item.people.map((p) => p.role), ['reviewer', 'reviewer']);
  assert.equal(authoredPullRequestFrom(prNode({ status: 'MERGED' })).state, 'done');
  assert.equal(authoredPullRequestFrom(prNode({ status: 'DRAFT' })).state, 'draft');
  assert.equal(authoredPullRequestFrom(prNode({ status: 'SOMETHING_NEW' })).state, 'open');
});

test('a review request names who is waiting and who else reviews', () => {
  const node = prNode({
    author: user(SAM, 'Sam Okafor'),
    reviewers: [{ approvalStatus: 'UNAPPROVED', user: user(PRIYA, 'Priya Nair') }, { approvalStatus: 'APPROVED', user: user(LEE, 'Lee Chen') }],
  });
  const item = reviewRequestFrom(node, PRIYA);
  assert.equal(item.kind, 'review');
  assert.equal(item.ref, 'review:https://git.example.com/pay/pull/7');
  assert.equal(item.myApproval, 'UNAPPROVED');
  assert.equal(item.otherReviewers, 1);
  assert.deepEqual(item.people, [{ id: SAM, name: 'Sam Okafor', role: 'author' }, { id: LEE, name: 'Lee Chen', role: 'co-reviewer' }]);
  // Their own pull request is not a review they owe.
  assert.equal(reviewRequestFrom(prNode(), PRIYA), null);
});

test('goals, projects, pages and meetings are normalised', () => {
  assert.equal(goalFrom(goalNode({ dueDateEndedAt: '2026-12-15' })).dueAt, Date.UTC(2026, 11, 15));
  assert.equal(goalFrom(goalNode({ archived: true })).state, 'done');
  assert.equal(projectFrom(projectNode({ state: 'OFF_TRACK' })).state, 'risk');
  assert.equal(projectFrom(projectNode({ state: 'OFF_TRACK' })).status, 'Off track');
  assert.equal(projectFrom(projectNode({ state: 'PAUSED' })).state, 'paused');
  assert.equal(projectFrom(projectNode({ state: 'DONE' })).state, 'done');
  assert.equal(projectFrom(projectNode({ state: 'BRAND_NEW' })).state, 'open');
  assert.equal(pageFrom(pageNode()).ref, '55');
  assert.equal(pageFrom(pageNode({ status: 'ARCHIVED' })).state, 'done');

  const meeting = meetingFrom(meetingNode(), PRIYA);
  assert.equal(meeting.organiser, true);
  assert.equal(meeting.attendeeCount, 4);
  // The person themselves and people who declined are not possible hosts.
  assert.deepEqual(meeting.people, [{ id: SAM, name: 'Sam Okafor', role: 'attendee' }]);
  assert.equal(meetingFrom(meetingNode({ creator: user(SAM, 'Sam Okafor') }), PRIYA).organiser, false);
});

test('one object reached down two paths is kept once', () => {
  const a = authoredPullRequestFrom(prNode());
  const b = { ...authoredPullRequestFrom(prNode()), linkedTo: 'PAY-1' };
  assert.deepEqual(uniqueByRef([a, null, b]), [a]);
});
