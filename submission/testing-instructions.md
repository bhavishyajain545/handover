# Testing instructions for judges: Handover

**Installation link** (Jira, with Confluence optional):

https://developer.atlassian.com/console/install/ce79a7e1-5d05-42e1-b4ca-fd224e7c91ac?signature=AYABeFhAon%2FAgiN9Fr6ZUkCf5h0AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBbHMuUmjKIfxCRUKrtovTrgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOcejxn6DqoSvIyM1gIBEIA7OlLHRy0kgYTJxQnERxNc7mjVtcSzLrE1xmK1EGUqVdVuKudaOQ%2FN8QYAY51t1sHfR5FiUIHxkDNOpuwAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFrnR5BBUPc08zs%2BAQkWgiJAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMjaZoA%2BXpxtkZ1njbAgEQgDvQscYX8CCZQ1rZDcEU3TBR%2FtzMyfKIiPZumHtwpVq2tyvn0N3BOWuENgrC9pqGqlVnQUTHEQOjdWYyngAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAQ8VqcKKYGFYh5NZDerBIYIAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyC06%2FChkUXHIUVFrECARCAO13ifK%2F3FiqeTLST08t6J%2BnSscmrWmeYskiGS97uc1A%2BPQBPPulY236QNNPXFe9OmXnzK7f%2B%2B7OT%2Ff%2BFAgAAAAAMAAAQAAAAAAAAAAAAAAAAAIKzXo9WJbTi4yE5M2bXl1T%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIDSoXCZDiNORmzK4gM8qwm3LUzowtrUNEVyhOSok42P8RRfIXt50md%2FpzugzKNK6fuBEj2zkDXk%2FDEGY7zvNYb4SM%3D&product=jira&product=confluence

## Before you install

- The app reads the Atlassian Teamwork Graph, so the person installing must be an **organization admin**.
- Install on **Jira**. Add **Confluence** as well if you want to try publishing the handover as a page.
- The first time you open the app, Jira asks you to **allow access**. The app reads the graph as you, so it shows only what you can already see.

## Five-minute tour

1. In Jira, open **Apps**, then **Handover**. The page builds your own handover for the next two weeks.
2. In **Who is going away?** choose someone who has work assigned to them on your site (yourself is fine). Set the first and last day away, and choose **Build handover**.
3. Read the headline and the five counters. Each item below has a coloured label (needs an owner, keep an eye on, can wait), the reason, and a cover picker with the suggestion and why it was made.
4. At the bottom, the grey line starting **Read from the Teamwork Graph** shows how many objects each read returned. If a read failed, a yellow box says which.
5. Change one or two covers, pick a default cover, type a note, and choose **Save plan**.
6. Open any Jira issue assigned to that person. In the right-hand column, open the **Handover** panel: it shows who is away, the dates and the cover. (The panel says "Away soon" if the first day is in the future and "Assignee away" from the first day.)
7. Back on the Handover page, open the **Who is away** tab to see saved plans, and the **Publish** tab to create the Confluence page.

## Getting a rich result

What you see depends on what your site has in the graph:

| To see | Your site needs |
|---|---|
| Work in flight | Issues assigned to the person, some with a due date inside the absence or a status in the "In progress" category |
| Suggested covers | The person in an Atlassian team (Atlassian Home, Teams) with at least one other active member |
| Open pull requests and reviews | A code host connected to Jira (GitHub for Atlassian, Bitbucket or GitLab) with pull requests that mention an issue key |
| Goals and projects | Goals or projects in Atlassian Home owned by the person |
| Meetings | A calendar connected to Atlassian |

With none of these the app still works and says "Nothing … is visible to you in the Teamwork Graph".

## Rovo agent

1. Open Rovo chat and choose **Handover Planner** from the agent selector at the top of the chat.
2. Ask: "I am away for the next two weeks. What do I need to hand over?" or "Who is waiting on a review from <name>?"
3. On an issue whose assignee has a saved plan, ask: "Who is covering this issue?"

## MCP tools

1. In Atlassian Administration open Apps, Sites, your site, Connected apps, Handover, View app details, and under Tools choose **Enable tools**.
2. Connect a client, for example: `claude mcp add --transport http handover https://mcp.atlassian.com/forge/ce79a7e1-5d05-42e1-b4ca-fd224e7c91ac`
3. Sign in when asked, then ask: "Use the handover tools: what does <name> need to hand over before 2026-12-08?"
4. Optional: copy `skills/handover/SKILL.md` from the repository into your agent's skills folder.

## Removing test data

On the Handover page, build the handover for the person again and choose **Remove plan**. The app stores nothing else.
