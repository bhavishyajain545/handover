# Steps only you can do: Handover

Run every command in your own terminal, inside `C:\Users\admin\Downloads\hackathon-projects\handover`. Never from a sandboxed shell.

## A. Done on 3 Dec 2026 (register, development deploy and install)

1. Register the app (name it `Handover`, developer space `bhavishya-dev`):
   `npm run forge -- register Handover`
2. Deploy to development:
   `npm run forge -- deploy`
3. Install on the demo site, Jira then Confluence (answer the prompts; you tick the consent):
   `npm run forge -- install --site one-atlas-hpju.atlassian.net --product jira`
   `npm run forge -- install --site one-atlas-hpju.atlassian.net --product confluence`

## B. When the app is checked and final

4. Production deploy and install (done on 3 Dec 2026; repeat the deploy after any code change):
   `npm run forge -- deploy -e production`
   `npm run forge -- install -e production --site one-atlas-hpju.atlassian.net --product jira`
   `npm run forge -- install -e production --site one-atlas-hpju.atlassian.net --product confluence`
5. (Done on 3 Dec 2026; the link is in `devpost.md`.) Developer console (developer.atlassian.com/console/myapps, Handover, Distribution): choose **Sharing**, fill the form (privacy policy URL = https://github.com/bhavishyajain545/handover/blob/main/PRIVACY.md; it stores personal data: yes), tick the legal boxes, copy the **installation link**.
6. (Done on 3 Dec 2026, and the MCP tools were checked from Claude Code.) Atlassian Administration, Apps, Sites, one-atlas-hpju, Connected apps, Handover, View app details, Tools: **Enable tools** (needed for the MCP check).
7. GitHub repository: done on 3 Dec 2026, https://github.com/bhavishyajain545/handover (public). After later changes: `git add -A`, `git commit`, `git push`.
8. Record the video: `python demo/make_video.py login` once, then `python demo/make_video.py all` with the `DEMO_*` variables set (see `video-script.md`).
9. Upload the video to YouTube as **Public**.
10. Devpost: new submission, paste from `devpost.md` and `testing-instructions.md`, replace every TODO (installation link, repository, privacy link, video link, app id in the MCP command), choose category **Apps for Business Teams** and the three bonus prizes, submit before 22 Dec 2026 12:00 pm Pacific.

Optional, for the fourth bonus prize (Marketplace): submit the app for listing from the developer console and paste the review ticket link into Devpost.

## Status, 3 Dec 2026

Submitted to Codegeist 2026 on Devpost: https://devpost.com/software/handover-04bwa7 (category Apps for Business Teams, bonus prize Best apps with Teamwork Graph integration). Video: https://youtu.be/Ni6q3_a_zTc. The entry can be edited until the deadline, 22 Dec 2026 12:00 pm Pacific.
