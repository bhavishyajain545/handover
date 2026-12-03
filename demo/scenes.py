"""Scenes of the Handover demo video: narration text and what the browser does.

Each scene's `act` is given the page and the number of seconds its narration
lasts, and should fill roughly that long. Nothing here fakes a result: every
scene drives the real app on the real site.

Set these to match the demo data before recording:
    DEMO_PERSON      display name of the person going away (default below)
    DEMO_ISSUE       an issue assigned to that person
    DEMO_APP_URL     the Handover page URL (Apps, then Handover; copy it from the address bar)
    DEMO_REPORT_URL  the Confluence page published from the app
"""

import datetime
import os
import re

SITE = "https://one-atlas-hpju.atlassian.net"
PROJECT = "ITO"
PERSON = os.environ.get("DEMO_PERSON", "Kevin Campbell")
# The page opens on "today, for two weeks"; the video keeps those dates so nothing has to be typed into a date picker.
_TODAY = datetime.date.today()
FROM = _TODAY.isoformat()
TO = (_TODAY + datetime.timedelta(days=13)).isoformat()
_RETURN = _TODAY + datetime.timedelta(days=14)
BACK = f"{_RETURN.day} {_RETURN.strftime('%B')}"
ISSUE = os.environ.get("DEMO_ISSUE", "ITO-9644")
APP_URL = os.environ.get("DEMO_APP_URL", "https://one-atlas-hpju.atlassian.net/jira/apps/ce79a7e1-5d05-42e1-b4ca-fd224e7c91ac/d2ec0abc-d509-4239-87e7-829c57ee0eb3")  # production: Apps, then Handover, copy the address
AGENT = "Handover Planner"
QUESTION = f"{PERSON} is away from {FROM} to {TO}. What needs a cover, and who is covering {ISSUE}?"


def _pause(page, seconds):
    page.wait_for_timeout(int(max(seconds, 0) * 1000))


def _left(started, seconds, floor=5.0):
    """Time left in a scene once loading is done: the narration keeps running while pages load."""
    import time
    return max(seconds - (time.time() - started), floor)


def _now():
    import time
    return time.time()


def _scroll_into_view(page, locator, block="start"):
    locator.first.wait_for(state="attached", timeout=45_000)
    locator.first.evaluate("(el, block) => el.scrollIntoView({behavior: 'smooth', block})", block)


def dismiss_popups(page):
    """Close Jira's own onboarding dialogs and spotlights so they do not cover the demo."""
    for _ in range(6):
        closed = False
        for name in ["Got it", "Done", "Skip", "Dismiss", "Close", "Not now", "Maybe later", "OK", "Next"]:
            try:
                button = page.get_by_role("button", name=name, exact=True)
                if button.count() > 0 and button.first.is_visible():
                    button.first.click(timeout=2000)
                    page.wait_for_timeout(600)
                    closed = True
                    break
            except Exception:
                continue
        if not closed:
            break
    page.keyboard.press("Escape")
    page.wait_for_timeout(300)


def _open_app(page):
    """The Handover page: by its URL when given, otherwise through the Apps menu."""
    if APP_URL:
        page.goto(APP_URL, wait_until="domcontentloaded")
    else:
        page.goto(f"{SITE}/jira/your-work", wait_until="domcontentloaded")
        page.get_by_role("button", name="Apps").first.click()
        _in_any_frame(page, "Handover", 30).click()
    page.get_by_role("button", name="Build handover").wait_for(state="visible", timeout=90_000)
    # The first load builds your own handover; wait for it so the page is still.
    page.get_by_text("Read from the Teamwork Graph").first.wait_for(state="attached", timeout=120_000)


def prepare(page):
    """Visit each screen once, off camera, so first-visit popups are gone before recording."""
    for url in [f"{SITE}/browse/{ISSUE}", f"{SITE}/jira/servicedesk/projects/{PROJECT}/queues"]:
        page.goto(url, wait_until="domcontentloaded")
        # Jira's onboarding dialog shows up several seconds after the page does.
        for _ in range(8):
            page.wait_for_timeout(2000)
            dismiss_popups(page)


def warm(page):
    """Off the clock: load the opening screen, so the video starts on a finished page."""
    page.goto(f"{SITE}/jira/servicedesk/projects/{PROJECT}/queues", wait_until="domcontentloaded")
    try:
        page.locator(f'a[href*="/browse/{PROJECT}-"]').first.wait_for(state="visible", timeout=60_000)
    except Exception:
        page.wait_for_timeout(8000)
    page.wait_for_timeout(2500)
    dismiss_popups(page)


def problem(page, seconds):
    # warm() already loaded the queue.
    _pause(page, seconds * 0.5)
    page.mouse.move(900, 500)
    page.mouse.wheel(0, 300)
    _pause(page, seconds * 0.5)


def build(page, seconds):
    started = _now()
    _open_app(page)
    dismiss_popups(page)
    # Choose the person.
    # The picker's placeholder sits under its input container, so the container is what takes the click.
    page.mouse.wheel(0, -2000)
    page.wait_for_timeout(400)
    page.locator(".fabric-user-picker__input-container").first.click()
    page.wait_for_timeout(500)
    page.keyboard.type(PERSON, delay=70)
    page.wait_for_timeout(3500)
    page.keyboard.press("Enter")
    page.wait_for_timeout(800)
    page.get_by_role("button", name="Build handover").click()
    # The headline names the person once their pack has replaced yours.
    page.get_by_text(f"{PERSON} is away", exact=False).first.wait_for(timeout=120_000)
    rest = _left(started, seconds, 8)
    _pause(page, rest)


def items(page, seconds):
    started = _now()
    first = page.get_by_role("heading", name="Who picks up what")
    _scroll_into_view(page, first, "start")
    rest = _left(started, seconds, 14)
    _pause(page, rest * 0.5)
    page.mouse.move(800, 600)
    page.mouse.wheel(0, 420)
    _pause(page, rest * 0.5)


def graph(page, seconds):
    started = _now()
    _scroll_into_view(page, page.get_by_text("Read from the Teamwork Graph").first, "center")
    rest = _left(started, seconds, 10)
    _pause(page, rest)


def plan(page, seconds):
    started = _now()
    heading = page.get_by_role("heading", name="Confirm the plan")
    _scroll_into_view(page, heading, "start")
    _pause(page, 1.5)
    note = page.get_by_label(f"Note for people who look for {PERSON}")
    note.click()
    # A saved plan already has a note; replace it rather than typing into the middle of it.
    page.keyboard.press("Control+A")
    page.keyboard.type(f"Back on {BACK}. For anything urgent, ask the cover.", delay=35)
    page.get_by_role("button", name="Save plan").or_(page.get_by_role("button", name="Update plan")).first.click()
    saved = page.get_by_text("Plan saved").first
    saved.wait_for(timeout=120_000)
    _scroll_into_view(page, saved, "center")
    rest = _left(started, seconds, 6)
    _pause(page, rest)


def issue(page, seconds):
    started = _now()
    page.goto(f"{SITE}/browse/{ISSUE}", wait_until="domcontentloaded")
    lozenge = page.get_by_text("Away soon").or_(page.get_by_text("Assignee away")).first
    try:
        lozenge.wait_for(state="attached", timeout=8_000)
    except Exception:
        # The panel starts collapsed. (A development install adds a second one, tagged DEV.)
        toggle = page.get_by_role("heading", name="Handover", exact=True).last
        toggle.wait_for(state="attached", timeout=60_000)
        toggle.scroll_into_view_if_needed()
        toggle.click()
        lozenge.wait_for(state="attached", timeout=90_000)
    _scroll_into_view(page, lozenge, "center")
    page.wait_for_timeout(800)
    loaded = _now()
    _pause(page, seconds)
    # The page load is fast-forwarded in the final video; the panel then stays up for the whole narration.
    return {"load": (started + 0.5, loaded)}


def report(page, seconds, report_url=None):
    started = _now()
    if not report_url:
        _pause(page, seconds)
        return
    page.goto(report_url, wait_until="domcontentloaded")
    page.get_by_role("heading", name="Who is covering").first.wait_for(timeout=60_000)
    rest = _left(started, seconds, 8)
    _pause(page, rest * 0.4)
    page.mouse.move(800, 600)
    page.mouse.wheel(0, 500)
    _pause(page, rest * 0.6)


def rovo(page, seconds):
    # Asked from the app page, not an issue: Jira's single-key shortcuts act on an open issue
    # if the chat box ever loses focus.
    _open_app(page)
    page.get_by_role("button", name="Ask Rovo").first.click()
    chat = _rovo_frame(page)
    # The chat input is a rich-text editor, not a plain text field.
    box = chat.locator('[contenteditable="true"]').last
    box.wait_for(state="visible", timeout=30_000)
    box.click()
    # Pick the agent from the selector at the top of the chat. (The @mention
    # list in the message box does not open reliably.)
    page.wait_for_timeout(2500)
    page.mouse.click(1262, 79)
    search = page.get_by_placeholder("Search agents")
    search.wait_for(state="visible", timeout=20_000)
    search.click()
    page.keyboard.type("Handover", delay=90)
    _in_any_frame(page, AGENT, 25).click()
    page.wait_for_timeout(3000)
    box = chat.locator('[contenteditable="true"]').last
    box.wait_for(state="visible", timeout=30_000)
    box.click()
    page.wait_for_timeout(1000)
    for attempt in range(3):
        page.keyboard.type(QUESTION, delay=35)
        page.wait_for_timeout(600)
        # The editor can drop the first keystrokes while it starts up.
        if QUESTION in (box.inner_text() or ""):
            break
        page.keyboard.press("Control+A")
        page.keyboard.press("Backspace")
        page.wait_for_timeout(1200)

    # The agent's wording varies from run to run, so watch the chat itself:
    # the answer has arrived when the text has grown well past the question
    # and has then stopped changing.
    def chat_length():
        try:
            return len(chat.locator("body").inner_text())
        except Exception:
            return 0

    page.keyboard.press("Enter")
    asked = _now()
    page.wait_for_timeout(2500)
    baseline = chat_length()
    last, steady = baseline, 0
    for _ in range(300):
        page.wait_for_timeout(500)
        now_len = chat_length()
        steady = steady + 1 if now_len == last else 0
        last = now_len
        if now_len - baseline > 250 and steady >= 8:
            break
    else:
        raise RuntimeError("Rovo did not answer within 150 seconds.")
    page.wait_for_timeout(2000)
    # The wait while Rovo thinks is sped up in the final video; say where it was.
    return {"wait": (asked, _now())}


def closing(page, seconds):
    _pause(page, seconds + 1.5)


def _count_text(page, text):
    total = 0
    for frame in page.frames:
        try:
            total += frame.get_by_text(text, exact=False).count()
        except Exception:
            continue
    return total


def _in_any_frame(page, text, timeout_s, nth_last=False):
    """First visible element with this text in any frame (menus and replies render in portals or frames)."""
    for _ in range(timeout_s * 2):
        for frame in page.frames:
            try:
                matches = frame.get_by_text(text, exact=False)
                count = matches.count()
                order = range(count - 1, -1, -1) if nth_last else range(count)
                for i in order:
                    if matches.nth(i).is_visible():
                        return matches.nth(i)
            except Exception:
                continue
        page.wait_for_timeout(500)
    names = [f.url[:80] for f in page.frames]
    raise RuntimeError(f"'{text}' did not appear in any frame. Frames: {names}")


def _rovo_frame(page):
    """Rovo chat may render in the page or in a frame; find whichever holds its input."""
    for _ in range(60):
        for frame in page.frames:
            try:
                if frame.get_by_text("How can I help", exact=False).count() > 0 and frame.locator('[contenteditable="true"]').count() > 0:
                    return frame
            except Exception:
                continue
        page.wait_for_timeout(1000)
    raise RuntimeError("Rovo chat input was not found.")

SCENES = [
    {
        "id": "problem",
        "act": problem,
        "narration": (
            "Someone on your team is going on leave on Monday. Their tickets, their pull requests, "
            "the reviews other people are waiting on, the project they own. "
            "It is all in different tools, and the handover note gets written from memory on the last afternoon. "
            "Whatever is forgotten simply stops."
        ),
    },
    {
        "id": "build",
        "act": build,
        "narration": (
            "Handover starts from the person. Pick who is going away, and the dates. "
            "The app walks the Atlassian Teamwork Graph from that person to everything they have in flight, "
            "and says, in one sentence, how much of it cannot wait."
        ),
    },
    {
        "id": "items",
        "act": items,
        "narration": (
            "Every item says what happens if nobody picks it up. Due during the absence. "
            "In progress, and would stand still for twelve days. A project that would lose its weekly update. "
            "And each one comes with a suggested cover, and the reason: already linked to this work, "
            "same team, and how much open work they have of their own. "
            "Items are spread, so one teammate does not inherit everything."
        ),
    },
    {
        "id": "graph",
        "act": graph,
        "narration": (
            "None of this was typed in. It is ten reads of the Teamwork Graph: the person's work items, "
            "the pull requests on that work, their reviews, goals, projects and meetings, "
            "then their teams, the members of those teams, and each member's own workload. "
            "You only ever see what you already have permission to see."
        ),
    },
    {
        "id": "plan",
        "act": plan,
        "narration": (
            "A suggestion is not a plan until a person confirms it. Change any cover, add a note, and save."
        ),
    },
    {
        "id": "issue",
        "act": issue,
        "narration": (
            "From that moment, every issue assigned to the person shows it. "
            "Who is away, until when, and who to talk to instead. "
            "Nobody has to find the handover note."
        ),
    },
    {
        "id": "report",
        "act": report,
        "narration": (
            "One click publishes the handover to Confluence, for the team and for the person coming back."
        ),
    },
    {
        "id": "rovo",
        "act": rovo,
        "narration": (
            "And you can simply ask. The Handover agent in Rovo uses the same engine, "
            "and the same four tools are available to any outside agent through the Atlassian M C P server."
        ),
    },
    {
        "id": "closing",
        "act": closing,
        "narration": (
            "The same items, the same covers, wherever you ask. "
            "Handover: nothing stops just because someone is away."
        ),
    },
]
