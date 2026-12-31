# claude-review-room

Review pull requests by talking with Claude. The Review Room page walks you through a pull request in a spoken guided tour, shows the code it's talking about, and answers your questions by voice while you look at the code. Questions that need the whole repository go to your Claude Code session, which answers back on the page. You keep review notes as you go, and Claude posts them to the pull request when you confirm.

[![Review Room: watch the 1-minute demo](docs/review-room-demo.png)](docs/review-room-demo.mp4)

_The demo has no sound for the reviewer's voice: what they said is marked with an orange box in the chat panel._

> **Unofficial.** This is a community plugin for Claude Code, not an Anthropic product. You use it at your own responsibility; it is provided as is, without warranty of any kind. See [LICENSE](LICENSE).

## How it works

| Part | Does | Runs on |
| --- | --- | --- |
| The Review Room page | Shows the files and code, speaks, listens, answers quick questions | a private claude.ai page (an Artifact), with your Claude account |
| Your Claude Code session | Loads pull requests, writes the tour, answers deep questions, posts the review | Claude Code, with this plugin |
| The page's database | Carries pull requests, tours, conversations, notes and what you're looking at between them | claude.ai |

- **Quick questions** ("why is this a string compare?") are answered on the page in a second or two. The page knows the PR's diff, the lines you can see, and your conversation so far. **Model** (bottom bar) picks the model that answers: Haiku (fast, the default), Sonnet or Opus, which are slower and better. If the one picked isn't available to you, claude.ai answers with another model of the same kind, and the page says so. Anything that needs the whole repository goes to your Claude Code session (below).
- **Deep questions** ("where else is this used?") go to the Claude Code session linked to the page. The page prepares the question and you send it with Enter: claude.ai lets a page send to Claude only during your own key press or click, and the page's quick answer uses that moment up. Claude Code researches the repository, then the page shows the code, speaks a short answer and puts the full answer in the chat panel. Each question still opens a comment thread on the page (that is how the page reaches your session), which Claude Code resolves without replying.
- **Pick a PR, don't type it:** the page's picker lists the pull requests waiting for your review, and the open pull requests of your 5 most recently pushed repositories and the ones you pin (☆). Click one and Claude Code loads it. The lists come from your Claude Code session, so **Refresh** asks it for fresh ones. You can still paste a PR link.
- **One session per pull request:** the header shows the Claude Code session that works on the PR you're looking at. **Change** starts a new session for the PR, gives you a line to paste into a session you already have, or switches to the page's default session. When the picker's "Start a new Claude Code session for each pull request I open" is on (the default), each PR you pick gets its own session.
- **A new session that gets stuck:** a session started for a PR can stop at a permission prompt with nobody watching. The session that started it checks on it every few minutes, and the page shows "The new session for … is waiting for you" with a link to open it.
- **Markdown files** open as a rendered preview of the file after the change, block by block, with their line numbers beside each block and colours that show what the PR did (see [Reading a Markdown preview](#reading-a-markdown-preview)). **Code** switches to the source view, and the choice holds while the page is open.
- **Stays current:** when your Claude Code session pushes to the branch of a pull request you have open, it reloads the pull request in the page, and when it edits the description, it updates that and what the tour says about it. A hook in the plugin reminds the session after each `git push`. Pushes and description edits by others are picked up when the session next checks the pull request: when you refresh the picker, ask a question about it, or GitHub reports activity on it. When new commits arrive while you're looking, the conversation says so, and the Start tour button turns orange, with a ⚠ beside it that explains why, until Claude has checked the tour against them. Click the ⚠ to have Claude update the tour.
- **Starts with the description:** the pull request's description sits above the file list, and is the first stop of its tour, where Claude goes through it in order, names the sections as it gets to them, and skips what isn't worth hearing, rather than reading it out. **Settings** in the picker turns that stop off or on for every repository, and can differ per repository. The change applies at once, to tours already written too. The description stays above the files either way.
- **Shows the PR's state:** an Open, Merged or Closed badge, coloured like GitHub's, appears beside the pull request link. The state is read when the pull request loads and when the picker refreshes; a cloud session also watches the pull request and updates the badge as soon as it is merged or closed.
- **Old pull requests clean themselves up:** **Settings** in the picker sets how many days to keep merged or closed pull requests with a conversation or notes (14 by default), merged or closed ones without (3), open ones and tours (forever by default), counted from when they were last used (loaded, viewed, talked about or noted), and the most to keep loaded (15). When the page opens, it removes the expired ones with their files and conversation, then the least recently used past the limit. Anything with notes you haven't posted is kept until you remove it yourself; Remove then asks before deleting the notes. Before loading something new past the limit, the page says what would go and lets you load anyway, pick what to remove from the list in Settings (which shows each one's size), or cancel. The one on screen is never removed, and only one open tab cleans up at a time.
- **Tour a repository, no pull request needed:** in the picker, under a repository, say what to show ("how billing works", "devops", or nothing for an overview), optionally a branch, and press **Start tour**. For a repository not in the list, type `owner/repo` (or its GitHub link) into the picker's bottom box and press **Open** to get the same form. Or ask Claude Code: `/review-room owner/repo devops`. Claude explores the repository, loads only the files the tour needs, and writes the stops. The file list shows the whole repository, with the files not loaded in grey: click one and Claude Code loads it (press Enter if asked). Each tour is kept under a short name like `devops`, with what you asked for, in the menu and the picker. A tour stays at the commit it was written for, unless you tick **Keep it current with new commits**. Its notes stay on the page; **What should I do with these?** asks Claude Code to list them and ask you what to do with them.
- **Table of contents:** jump to any stop of a tour, grouped in chapters: from the timeline under the ← → buttons (hover a mark for its chapter and stop; stops you've opened are green), or from the ⌄ menu on the Start tour button.
- **Comments per pull request:** in claude.ai's comment mode, click a line to comment on it. A comment's pin shows only on its own pull request and file, and the comment list names each one's pull request, file and line ("acme/shop#42 · src/billing.js:9"). Picking a comment in the list opens its pull request and line. Comments made before this version have no pull request and show only in the list.
- **Read aloud:** right-click the code to have it read out word for word, with no comment: the selection, from the word you clicked, from that line or section, or the whole file. Shift+right-click gives the browser's own menu.
- **Previous version of a change:** click the bar or line number of a rewritten (orange) line to see what its lines said before, in red above the new ones, with the removed words marked. A run of changed lines opens together, up to 10 at a time. The same click hides it. Right-click the code to show or hide them all in the file. In the Markdown preview, click a changed block's line numbers to see the block as it was.
- **Back and forward:** the ‹ › buttons above the code return to where you were before you moved to another file.
- **Several pull requests:** each loaded PR keeps its own tour, conversation and notes. Switch between them from the menu in the page's header, or use **+ Open a PR or tour a repository…** to open the picker.

## Installation

In a Claude Code terminal session:

```text
/plugin marketplace add pinkasey/claude-review-room
/plugin install review-room@claude-review-room
```

On claude.ai: open **Customize**, then **Plugins**, add the marketplace `pinkasey/claude-review-room`, add the **review-room** plugin, and start a new Claude Code session on the web.

## Use

1. In a Claude Code session, ask: "Open the Review Room." Pick a pull request on the page. Or name one: "Open PR 123 of owner/repo in the Review Room." For a tour of a repository without a pull request: `/review-room owner/repo what to show`.
2. Open the page's link in **Chrome or Edge on a computer**, and press **Start tour**.
3. Talk:

| Key | Does |
| --- | --- |
| Space | Talk. While Claude speaks: pause and resume |
| T | Cut in and talk while Claude speaks |
| ← → | Previous and next tour stop |
| F | Show or hide the file list |
| C | Show or hide the conversation. Drag its left edge to make it wider or narrower |
| [ ] | Previous and next change in the file |
| Esc | Stop speaking |
| Enter | Send a pending question to Claude Code |

Press ↻ on one of Claude's messages to hear it again from the start; **Repeat stop** replays the current tour stop. Say "next", "back" or "repeat" to move through the tour, and "note that…" to save a review note. When you're done, ask Claude Code: "Post my Review Room notes."

## Reading a Markdown preview

| You see | It means |
| --- | --- |
| Green bar and fill | The PR added this block. Every block of a new file is green. |
| Orange bar and fill | The PR changed this block: it rewrote a line of it, or added lines to it. |
| Red "removed" line | The PR removed text here. **Code** shows the source. |
| Yellow border | Claude is pointing here, on a tour stop or in an answer. It says nothing about what changed, and the change colours show through it. In tables and code blocks it goes around the rows and lines pointed at; the code view uses the same border. |

In code blocks, only the lines the PR touched are coloured. A table isn't marked as a whole: a new row is green, and a rewritten row gets an orange bar on its left and colours only the cells it changed, with the changed words in darker green.

The code view uses the same colours per line. On an orange line, a darker green marks the exact text the PR added or changed, as on GitHub.

## Limits

- **Voice:** speaking and listening work in Chrome and Edge on a computer. The Claude mobile apps, Safari and Firefox can't use them; there you can type and read. Android Chrome is untested.
- **One at a time:** you can't dictate while Claude is speaking. Press Space to pause or T to cut in.
- **Deep questions need a running session.** A Claude Code session on the web stops after a while of inactivity; the page then shows that no session is linked. Ask any session with the plugin to open the Review Room again to relink it.
- **Quick answers use your Claude usage**, and see the PR's diff, what's on screen, any changed file in full (or, in a tour, any file of the repository) and a short project brief Claude Code writes when it loads the PR (the ids, rules and decisions the code refers to), not the rest of the repository. They read the files they need by themselves, and ask you first only for a file over 100 KB. When the answer isn't there, they offer to ask Claude Code instead of guessing.
- **Large repositories in a tour:** the tour loads about 40 files; the rest load when you click them or when an answer needs them. claude.ai lets the page ask Claude Code only shortly after you press a key or click, so a slow answer may offer to send the question to Claude Code instead. GitHub's file list stops at about 100,000 files; Claude tells you when it was cut short.
- **Large PRs:** the loader takes the first 100 changed files, and leaves out the content of files over about 400 KB.
- **Sharing:** the page holds the code of the PRs you load, your conversations and your notes. Anyone you share the page with can read them, so don't share it if the code is private.

## Testing changes

Keep a second page, **Review Room dev**, for trying a branch before it ships. In a Claude Code session with the branch checked out, ask: "Publish `page/review-room.html`, with `page/review-room.css` as its `review-room.css` file, from this checkout as Review Room dev, link it to this session, and follow `skills/review-room/SKILL.md` from this checkout." The session follows the branch's skill directly, so nothing needs installing. The real Review Room skips the dev page.

Unit tests run on every pull request (`.github/workflows/ci.yml`). To run them locally:

```bash
python3 -m unittest discover tests
```

```bash
node --test tests/page.test.js
```

The second needs Node and Playwright with Chromium (`npm install --no-save playwright` and `npx playwright install chromium`). It loads the page against a fake `window.claude`, so it checks the page's own behaviour, not the claude.ai platform.

## Layout

- `page/review-room.html`: the page. It shows the plugin version at the bottom right: bump it with `.claude-plugin/plugin.json`.
- `page/review-room.css`: the page's styles, published beside it.
- `tools/load_pr.py`: loads a pull request into JSON for the page's database (needs `gh`).
- `tools/load_repo.py`: loads a repository tour: the file list and the files you name (needs `gh`).
- `tools/list_prs.py`: lists recent and pinned repositories' open pull requests for the picker (needs `gh`).
- `hooks/after_push.py`: after a `git push` to a loaded pull request's branch, reminds the session to reload it in the page.
- `tests/`: unit tests for the tools and the hook (`test_tools.py`), and browser tests for the page (`page.test.js`).
- `skills/review-room/SKILL.md`: what Claude Code does: set up the page, load PRs and write tours, answer the page's questions, post the review.
