# Handover

A cover plan for everything a person has in flight, built from the Atlassian Teamwork Graph. A Forge app for Jira, made for Codegeist 2026.

When someone goes on leave, changes team or is off sick, their work does not stop being needed. A review somebody is waiting on, a ticket due next week, a project that needs its weekly update: these sit in different tools, and the handover note, if there is one, is written from memory on the last afternoon.

Handover starts from the person and walks the Teamwork Graph to everything they have in flight. It says what happens to each item if nobody picks it up, suggests who should cover it and why, and once a person confirms the plan, shows the cover on every issue the absent person is assigned.

## What it does

| Surface | What you get |
|---|---|
| Handover page (Apps, then Handover) | Pick a person and dates. See every open item sorted by urgency, with the reason and a suggested cover. Change covers, save the plan. |
| Issue panel | On any issue whose assignee is away: who is away, until when, and who to talk to instead |
| Confluence page | The handover as a page: who is covering, every item, what is still uncovered |
| Rovo agent | "I am away for two weeks, what do I need to hand over?" answered from the same engine |
| MCP tools | The same four read-only tools for external agents, through the Atlassian MCP server |

## What it reads from the Teamwork Graph

Starting from one person:

| Read | Curated query | Used for |
|---|---|---|
| Work items assigned to them | `atlassianUserAssignedJiraWorkItems` | Work in flight, due dates, who raised each item |
| Pull requests on that work | `jiraWorkItemLinkedExternalPullRequests` | Open pull requests and their reviewers (second hop) |
| Pull requests they wrote | `atlassianUserPullRequests` (CREATED) | Approved and unmerged, or changes requested |
| Pull requests they review | `atlassianUserPullRequests` (REVIEWED) | Who is waiting on them |
| Goals and projects they own | `atlassianUserGoalsAndProjects` (OWNS) | Updates that would stop, target dates in the absence |
| Calendar events | `atlassianUserLinkedExternalCalendarEvents` | Meetings they organise that need a host |
| Pages they wrote | `atlassianUserContent` (CREATED) | For information |
| Their teams | `atlassianUserInTeams` | Where to look for a cover |
| Each team's members | `atlassianTeamMembers` | Possible covers (second hop) |
| Each candidate's own work | `atlassianUserAssignedJiraWorkItems` | How loaded each possible cover already is (third hop) |

Every read runs as the person using the app, so a handover never shows work the viewer could not already open. A read that fails is listed as "could not be read"; it is never shown as an empty list.

## How urgency is decided

- **Needs an owner**: someone is waiting on their review; work is overdue, due during the absence or due within two days of the return; work is in progress and the absence is five days or longer; a pull request is approved and unmerged or has changes requested; a project is at risk or off track; a goal or project target date falls in the absence.
- **Keep an eye on**: open pull requests waiting for review; goals and projects they own; meetings they organise.
- **Can wait**: work not started with no near date; drafts; paused projects; pages.

Finished work, merged or declined pull requests, reviews already approved and meetings they only attend are left out.

## How a cover is suggested

For each item that cannot wait, candidates (teammates and people already linked to the person's work; bots and deactivated accounts are removed) are ranked by: being linked to that item (already a reviewer, raised the work item, attends the meeting), being linked to the person's other items, sharing a team, and having less open work of their own. Items are spread so one person does not inherit everything, and the author of a pull request is never suggested as its reviewer. The reasons are shown next to every suggestion. A suggestion becomes a plan only when a person saves it.

## What it deliberately does not do

It does not read what anyone viewed, how active they are, or how much they get done. It does not reassign issues or merge anything. A saved plan stores people, dates and item references, never titles or content.

## Project layout

```
manifest.yml          Forge modules, scopes, Rovo agent, MCP server
src/engine/           Dates, item shapes, urgency rules, cover suggestions, pack, plan, report. No Forge imports
src/services/         Teamwork Graph reads, Jira people, Confluence, storage, orchestration, behind injectable clients
src/index.js          UI resolvers
src/actions.js        Rovo actions, also exposed as MCP tools
src/frontend/         UI Kit page and issue panel
skills/handover/      SKILL.md for third-party agents that use the MCP tools
tests/                node:test suites
```

## Develop

Forge CLI 16 needs Node 22 or 24. Both are installed inside this project, so the system Node version does not matter.

```
npm install
npm test
npm run forge -- login
npm run forge -- register
npm run forge -- deploy
npm run forge -- install
```

`forge register` replaces the placeholder app id in `manifest.yml`. Installing needs an organization admin, because of the Teamwork Graph scopes. Install on Jira; add Confluence (`forge install --product confluence`) to publish pages.

## Using the MCP tools from another agent

An organization admin enables the app's tools once (Atlassian Administration, Apps, Sites, your site, Connected apps, Handover, View app details, Tools, Enable tools). Then:

```
claude mcp add --transport http handover https://mcp.atlassian.com/forge/ce79a7e1-5d05-42e1-b4ca-fd224e7c91ac
```

Copy `skills/handover/SKILL.md` into the agent's skills folder so it knows when and how to call the tools.

## Status

75 unit tests pass (`npm test`). Deployed to the Forge production environment and installed on a Jira + Confluence demo site.

Checked by hand on the live site on 3 Dec 2026:

| Surface | Environment | Result |
|---|---|---|
| Handover page | production | Real graph data: 33 goals and projects for one user; four work items due inside the absence for another, each marked "needs an owner" with a suggested cover and reasons |
| Save plan, "Who is away" | production and development | Plan saved with named covers and a note; listed for everyone |
| Issue panel | production | "Assignee away", the dates, the cover named for that issue, and the note |
| MCP tools | production | Claude Code as an outside client called two tools and got the same four items and covers as the page (`demo/mcp-proof.png`) |
| Confluence page | production | Published with the cover table and all sections |
| Rovo agent | production | Answered from two of its four actions, same result as the page |

Not yet checked: item types the demo site has no data for (reviews owed, pull requests, meetings). See `submission/` for the Devpost draft, judge instructions and the video script.
