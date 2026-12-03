# Devpost submission draft: Handover

Category: **Apps for Business Teams** (managers, team leads, HR and people operations; anyone who has to keep work moving when someone is away)

Bonus prizes entered: **Best apps with Teamwork Graph integration**, **Best Agents (Rovo)**, **Best app with Atlassian MCP**

Things marked TODO are filled in after the production install (see `user-steps.md`).

---

## Tagline

Nothing stops just because someone is away.

## Inspiration

Every team has had this week. Someone goes on leave on Monday. On Wednesday a colleague asks in chat who is reviewing their pull request, and nobody knows. On Friday a ticket misses its date because the only person who knew about it is on a beach. The handover note existed. It was written from memory at five o'clock on the last afternoon, and it listed the three things its author happened to remember.

The information was never missing. It was in Jira, in the code host, in the calendar and in the goals page, and each of those knew one part. The Teamwork Graph is the first place where all of it hangs off one node: the person.

## What it does

Pick a person and the dates they are away. Handover walks the Teamwork Graph from that person and builds a cover plan:

- **Everything in flight.** Work items assigned to them, pull requests on that work, pull requests they wrote, reviews they owe, goals and projects they own, meetings they organise, pages they wrote recently.
- **What happens if nobody picks it up.** Each item gets a plain reason, not a score: "Due 10 Dec, during the absence", "Sam is waiting on this review, and there is no other reviewer", "Approved and ready to merge; nobody would merge it", "At risk and losing its owner for 12 days".
- **Three levels.** Needs an owner, keep an eye on, can wait. Finished work is left out. Work that can wait gets no cover, so the list a manager has to act on stays short.
- **A suggested cover for each item, with the reasons.** Someone already reviewing the pull request, the person who raised the ticket, a teammate, and how much open work each of them already has. Items are spread so one person does not inherit everything. The author of a pull request is never suggested as its reviewer.
- **A plan a person confirms.** Change any cover, set a default cover, add a note, save.
- **The cover, where people look for it.** Once a plan is saved, every Jira issue assigned to the absent person shows a Handover panel: who is away, until when, who to talk to instead.
- **A Confluence page** for the team and for the person coming back.
- **A Rovo agent**: "I am away for the next two weeks. What do I need to hand over?"
- **Four MCP tools** with the same answers for any outside agent (checked with Claude Code as the client), and a `SKILL.md` that teaches a third-party agent when and how to call them.

## Who it is for

- The person going away, on their last morning rather than their last afternoon.
- The manager or team lead who has to decide who covers what.
- People operations, for planned leave and for the unplanned kind, when the person is not there to write a note at all.
- Everyone else, who only wants to know: this ticket's owner is away, who do I ask?

## How the Teamwork Graph is the core

There is no Handover without the graph. The app makes ten kinds of read, three hops deep, all through curated queries with `requestTeamworkGraph`:

1. Person to work items (`atlassianUserAssignedJiraWorkItems`)
2. Each open work item to its pull requests (`jiraWorkItemLinkedExternalPullRequests`)
3. Person to pull requests they wrote (`atlassianUserPullRequests`, CREATED)
4. Person to pull requests they review (`atlassianUserPullRequests`, REVIEWED)
5. Person to goals and projects they own (`atlassianUserGoalsAndProjects`, OWNS)
6. Person to calendar events (`atlassianUserLinkedExternalCalendarEvents`)
7. Person to pages they wrote (`atlassianUserContent`, CREATED)
8. Person to teams (`atlassianUserInTeams`)
9. Each team to its members (`atlassianTeamMembers`)
10. Each possible cover to their own work items, to measure their load

The suggestion engine uses the relationships themselves as evidence: a reviewer edge, a reporter edge, an attendee edge and a team edge each count for something, and the reason shown to the user names the edge.

Two properties of the graph shaped the design:

- **It answers as the user.** A handover built by a manager shows only what that manager may see. The app adds no permission model of its own and cannot leak work across teams.
- **It fails quietly.** A missing scope returns an empty list, and errors come back inside HTTP 200. Each read is its own operation, a failed read is listed under "Not everything could be read", and the footer of every handover says how many objects each read returned. An empty section always means "nothing there", never "could not look".

## What it deliberately does not do

It is a handover tool, not a monitoring tool. It does not read what anyone viewed or when they were active, and it does not score anyone's output. It does not reassign issues or merge code; it tells people who to talk to. A saved plan stores people, dates and item references, never titles or content.

## How I built it

- **Forge**, UI Kit (`@forge/react`): a `jira:globalPage` for the planner and a `jira:issueContext` panel for the cover; Forge KVS for saved plans.
- **Teamwork Graph API**: curated queries only (raw Cypher is closed to new apps), paginated, each as a named operation.
- **Rovo**: a `rovo:agent` with four actions; the same actions exposed through `rovo:mcp`; an open `SKILL.md` for third-party agents.
- **Jira REST** to tell real, active people from bots and deactivated accounts in a team; **Confluence v2** for the page.
- The app makes no call outside Atlassian and is eligible for **Runs on Atlassian**.
- The rules are a pure engine with no Forge imports (dates, item shapes, urgency, cover suggestion, pack, plan, report), so the page, the issue panel, the Confluence page, the agent and the MCP tools all answer from the same code. 75 unit tests.

## Checked on a live site

On a Jira Service Management demo site with sample teams, goals and projects (3 Dec 2026; page, plan and issue panel in production, Confluence page and Rovo agent in development):

| Surface | Result |
|---|---|
| Handover page | Built a pack for a user who owns 33 goals and projects: 33 items to watch, covers spread across eight teammates, each with its reason |
| Work with due dates | For a user with four sub-tasks due inside the absence: "4 items need an owner", each with "Due 7 Dec, during the absence" |
| Covers | Bot-named accounts in the team were left out; each candidate's open work was read from the graph |
| Save plan | Saved a plan with a default cover; the page showed it as saved and listed it under "Who is away" |
| Issue panel | An issue assigned to the absent person showed "Assignee away", the dates, the cover named for that issue and the note |
| Confluence | Published the page with the cover table and all sections |
| Rovo agent | Asked what needs a cover and who covers an issue; the agent called both actions and gave the same answer as the page |
| MCP tools | Claude Code, as an outside client, called the tools through the Atlassian MCP server and got the same items and covers as the page |

## Challenges

- **The graph turns away bursts.** A handover needs twenty to thirty reads. Sent all at once, some came back refused, and a different handful each time, so a handover would quietly lose its work items or its teams. The app had been built to report a failed read rather than show an empty list, which is how this was caught: first as a yellow warning in a video take, then when an outside agent said the answer "isn't complete". Reads now go three at a time and a refused read is retried with a jittered wait.

- **Pull request authors.** A code host often does not tell Atlassian which Atlassian account wrote a pull request, so "pull requests by this user" can be empty for someone with five open. The reliable path is a second hop: person, to their open work items, to the pull requests linked to each. The app does both and merges them.
- **Teams contain more than people.** A team's member list includes bots and former colleagues. Suggesting a bot as a cover would end the demo. The app checks every candidate against Jira and drops anything that is not an active human account, and says so if Jira cannot tell.
- **Not turning into surveillance.** The graph can say a great deal about a person. I kept to what a colleague would need in order to cover, left out activity entirely, and made the agent's instructions say the same.
- **Suggestions that are honest about how weak they are.** When nobody is linked to an item, the app still suggests the least loaded teammate, but it says that is the reason. When there is no candidate at all, the item is shown as uncovered rather than hidden.

## What I learned

The interesting data in the graph is the edges. "Sam is a reviewer on this pull request" is worth more to a handover than anything in the pull request itself.

## What's next

- Write the plan back: reassign or add the cover as a watcher, on confirmation.
- Sprint and on-call awareness, and a "returning" view: what changed on your items while you were away.
- Calendar-driven prompts: a week before a long out-of-office event, offer to build the handover.
- Marketplace listing.

## Built with

forge, teamwork-graph, rovo, atlassian-mcp, jira, confluence, javascript, react, node.js

## How it meets the main technology requirement

Handover is a Forge app (manifest, UI Kit front end, Forge functions, Forge storage). It integrates with Jira (global page, issue context panel, Jira REST), the Teamwork Graph (ten curated-query reads), Rovo (agent and actions), the Atlassian MCP server (`rovo:mcp`) and Confluence (published page).

## Bonus prize write-ups

**Teamwork Graph.** The app consumes the Teamwork Graph API as its only source of what a person has in flight: ten curated queries, three hops, starting from a user ARI. See "How the Teamwork Graph is the core" above. The handover footer lists the object count each read returned, on screen in the video.

**Rovo agents.** `rovo:agent` "Handover Planner" with four `action` modules (prepare-handover, list-waiting-on-person, list-current-handovers, get-issue-cover). The actions are reusable by any other agent. The agent resolves a person from a name, works out dates from phrases like "next two weeks", and is instructed to report suggested and confirmed covers exactly as the tool does.

**Atlassian MCP.** The same four actions are exposed as tools through `rovo:mcp`. `skills/handover/SKILL.md` in the repository is an open skill file for third-party agents. Checked with Claude Code as the external client on 3 Dec 2026: it connected to the app's endpoint (`https://mcp.atlassian.com/forge/ce79a7e1-5d05-42e1-b4ca-fd224e7c91ac`), signed in, called two of the tools, and returned the same four items and the same four covers the Handover page shows, plus the cover for one issue. The screenshot is `demo/mcp-proof.png` in the repository and is shown in the video.

## Testing instructions for judges

See `testing-instructions.md` (paste it into the Devpost field).

**Installation link** (Jira, with Confluence optional):

https://developer.atlassian.com/console/install/ce79a7e1-5d05-42e1-b4ca-fd224e7c91ac?signature=AYABeFhAon%2FAgiN9Fr6ZUkCf5h0AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBbHMuUmjKIfxCRUKrtovTrgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOcejxn6DqoSvIyM1gIBEIA7OlLHRy0kgYTJxQnERxNc7mjVtcSzLrE1xmK1EGUqVdVuKudaOQ%2FN8QYAY51t1sHfR5FiUIHxkDNOpuwAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFrnR5BBUPc08zs%2BAQkWgiJAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMjaZoA%2BXpxtkZ1njbAgEQgDvQscYX8CCZQ1rZDcEU3TBR%2FtzMyfKIiPZumHtwpVq2tyvn0N3BOWuENgrC9pqGqlVnQUTHEQOjdWYyngAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAQ8VqcKKYGFYh5NZDerBIYIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyC06%2FChkUXHIUVFrECARCAO13ifK%2F3FiqeTLST08t6J%2BnSscmrWmeYskiGS97uc1A%2BPQBPPulY236QNNPXFe9OmXnzK7f%2B%2B7OT%2Ff%2BFAgAAAAAMAAAQAAAAAAAAAAAAAAAAAIKzXo9WJbTi4yE5M2bXl1T%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIDSoXCZDiNORmzK4gM8qwm3LUzowtrUNEVyhOSok42P8RRfIXt50md%2FpzugzKNK6fuBEj2zkDXk%2FDEGY7zvNYb4SM%3D&product=jira&product=confluence

**Source code:** https://github.com/bhavishyajain545/handover

**Privacy policy:** https://github.com/bhavishyajain545/handover/blob/main/PRIVACY.md

**Video:** TODO (YouTube URL)
