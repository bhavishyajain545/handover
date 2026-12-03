# Privacy policy: Handover

Last updated: 3 December 2026

Handover is a Forge app for Jira (with Confluence optional), built and run by Bhavishya Jain as an individual developer. This page says what the app reads, what it stores, and where.

## Where the app runs

The app runs entirely on Atlassian Forge. Its code and its storage are hosted by Atlassian. It makes no calls to any server outside Atlassian, and it has no analytics, advertising or tracking of its own.

## What the app reads

To build a handover for a person, the app reads from your Atlassian site, with the permissions of the person using the app:

- from the Atlassian Teamwork Graph: the work items assigned to that person; pull requests linked to those work items, written by the person or awaiting their review; goals and projects they own; calendar events they organise; pages they created in the last 90 days; the teams they belong to and the members of those teams; and, for up to ten possible covers, the work items assigned to each (to count how many are open);
- from Jira: display names and whether an account is an active person, and the assignee of an issue when the issue panel is opened;
- from Confluence: the names of spaces, when you choose where to publish.

Because every read uses the viewer's own permissions, the app cannot show anyone an item they could not already open.

The app does not read what a person has viewed, when they were active, or anything about how much or how well they work.

What is read is used to build the page you are looking at and is not copied anywhere, except as described below.

## What the app stores

The app stores one thing in Forge storage for your site: **saved handover plans**. A plan holds:

- the display name and Atlassian account id of the person who will be away, and the first and last day of the absence;
- the display name and account id of each person named as a cover, and the reference of the item they cover (a Jira issue key, a pull request link, or an Atlassian object id);
- an optional note, written by whoever saves the plan;
- the display name and account id of who saved the plan, and when.

A plan does not store the title, description or content of any item. A person has at most one plan at a time; saving a new one replaces it.

## What the app writes to your site

When you publish a handover, the app creates a Confluence page in the space you choose. The page lists the items in the handover, with their titles, and mentions the people covering them. It is created with your permissions and is an ordinary page: anyone who can see that space can read it, so choose the space accordingly.

## Who can see it

A saved plan's dates, default cover and note are visible to people on your site who use the app, in the same way an out-of-office message is. The item list of a handover is rebuilt from the Teamwork Graph for each viewer and shows only what that viewer may see. The developer has no access to your site's data. Atlassian may share app logs with the developer for troubleshooting if your site's administrators allow it; the app logs errors only, without item content.

## Keeping and deleting data

A plan can be removed on the Handover page by the person it is about or by whoever saved it. Uninstalling the app removes its storage for your site in line with Atlassian's Forge data retention rules. Confluence pages the app published stay until you delete them.

## Personal data declaration

Because saved plans contain Atlassian account ids and display names, the app is declared to Atlassian as an app that stores personal data.

## Contact

Questions or requests about this policy: jainbhavishya545@gmail.com
