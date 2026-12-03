# Demo video script: Handover (target about 2:40, limit 5:00)

The video is recorded by `demo/make_video.py`, which drives the real app in a browser and lays text-to-speech narration over it. The narration below is the same text as in `demo/scenes.py`; change it there. About 325 words.

Record against demo data where the person going away has: two or more open work items (one due inside the absence, one in progress), a pull request linked to one of them, at least one goal or project they own, and a team with two or more other active members.

## 1. The problem (about 0:00 to 0:18)
**Screen:** the project's queue in Jira, with the person's name visible as assignee.

> Someone on your team is going on leave on Monday. Their tickets, their pull requests, the reviews other people are waiting on, the project they own. It is all in different tools, and the handover note gets written from memory on the last afternoon. Whatever is forgotten simply stops.

## 2. Build the handover (0:18 to 0:38)
**Screen:** Apps, Handover. Choose the person, set the two dates, Build handover. The headline and the five counters appear.

> Handover starts from the person. Pick who is going away, and the dates. The app walks the Atlassian Teamwork Graph from that person to everything they have in flight, and says, in one sentence, how much of it cannot wait.

## 3. Items, reasons and covers (0:38 to 1:10)
**Screen:** scroll through "Who picks up what" and the first sections. Reasons and "Suggested: …" lines are readable.

> Every item says what happens if nobody picks it up. Due during the absence. In progress, and would stand still for twelve days. A project that would lose its weekly update. And each one comes with a suggested cover, and the reason: already linked to this work, same team, and how much open work they have of their own. Items are spread, so one teammate does not inherit everything.

## 4. Where it comes from (1:10 to 1:35)
**Screen:** the footer line "Read from the Teamwork Graph: …" with the counts.

> None of this was typed in. It is ten reads of the Teamwork Graph: the person's work items, the pull requests on that work, their reviews, goals, projects and meetings, then their teams, the members of those teams, and each member's own workload. You only ever see what you already have permission to see.

## 5. Confirm the plan (1:35 to 1:48)
**Screen:** "Confirm the plan": type the note, Save plan, the green "Plan saved" message.

> A suggestion is not a plan until a person confirms it. Change any cover, add a note, and save.

## 6. On the issue (1:48 to 2:02)
**Screen:** an issue assigned to the person; the Handover panel in the right column.

> From that moment, every issue assigned to the person shows it. Who is away, until when, and who to talk to instead. Nobody has to find the handover note.

## 7. Confluence (2:02 to 2:10)
**Screen:** the published page.

> One click publishes the handover to Confluence, for the team and for the person coming back.

## 8. Rovo and MCP (2:10 to 2:30)
**Screen:** Rovo chat with the Handover Planner agent answering the question. Then, if `demo/mcp-proof.png` exists, a still of an external MCP client calling the same tool.

> And you can simply ask. The Handover agent in Rovo uses the same engine, and the same four tools are available to any outside agent through the Atlassian M C P server.

(Still, if present) > And this is an external client. Claude Code connects to the app's M C P endpoint, calls the same tool, and gets the same handover: the same items, the same covers.

## 9. Close (2:30 to 2:40)

> The same items, the same covers, wherever you ask. Handover: nothing stops just because someone is away.

## Recording

```
pip install playwright edge-tts
python demo/make_video.py login
.\demo\record.ps1 all
```

`record.ps1` sets the Confluence page URL and runs `make_video.py`. To redo some scenes only: `.\demo\record.ps1 record 'issue,rovo'` (quote the list). The person, the issue and the app URL are set at the top of `demo/scenes.py`; the dates are always today plus two weeks, which is what the page opens on. Needs `ffmpeg` on the path. The browser profile in `demo/.profile` holds your Atlassian session and must not be committed.

A first full cut was recorded against production on 3 Dec 2026 (2 min 46 s). Before the final take: uninstall the development install so only one Handover panel shows, and move ITO-9646 to "Work in progress" if you want an in-progress item on screen.
