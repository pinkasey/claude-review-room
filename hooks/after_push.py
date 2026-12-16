"""PostToolUse hook: after a `git push`, if the pushed branch is the head of a pull request
loaded in the Review Room (tools/load_pr.py records them), remind Claude to reload it there.
Silent for every other command and push."""
import json, os, re, subprocess, sys

LOADED = os.path.expanduser("~/.claude/review-room/loaded.json")


def repo_of(url):
    m = re.search(r"(?:github\.com[:/]|/git/)([\w.-]+/[\w.-]+?)(?:\.git)?/?$", url or "")  # /git/: a git proxy's remote
    return m.group(1).lower() if m else None


def git(cwd, *args):
    try:
        return subprocess.check_output(["git", "-C", cwd, *args], text=True, stderr=subprocess.DEVNULL).strip()
    except (OSError, subprocess.CalledProcessError):
        return ""


def is_push(cmd):
    """A `git push` or `git -C DIR push` that runs as a command of its own, not the words in some text."""
    return re.search(r"(?:^|[;&|(]|\n)\s*git\s+(?:-C\s+\S+\s+)?push\b", cmd) is not None


def matches(loaded, repo, branch):
    return sorted(k for k, v in loaded.items() if repo and branch and v.get("repo", "").lower() == repo and v.get("head") == branch)


def message(keys):
    names = ", ".join(k.replace("~", "/").replace("@", "#") for k in keys)
    return (f"You pushed the branch of {names}, which is loaded in the Review Room. If it is still loaded there, "
            "reload it now (review-room skill, section 3, \"Keep it current\"), so the page shows this push.")


def main():
    event = json.load(sys.stdin)
    cmd = (event.get("tool_input") or {}).get("command", "")
    if event.get("tool_name") != "Bash" or not is_push(cmd):
        return
    try:
        loaded = json.load(open(LOADED))
    except (OSError, ValueError):
        return
    m = re.search(r"\bgit\s+-C\s+(\S+)", cmd)
    cwd = os.path.expanduser(m.group(1).strip("\"'")) if m else event.get("cwd") or os.getcwd()
    keys = matches(loaded, repo_of(git(cwd, "remote", "get-url", "origin")), git(cwd, "branch", "--show-current"))
    if keys:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": message(keys)}}))


if __name__ == "__main__":
    assert repo_of("https://github.com/O/R.git") == "o/r" and repo_of("git@github.com:o/r") == "o/r"
    assert repo_of("http://127.0.0.1:1234/git/O/R") == "o/r" and repo_of("https://gitlab.com/o/r") is None
    assert is_push("git push") and is_push("cd x && git push -q origin b") and is_push("git -C /p push") and is_push("a\ngit push")
    assert not is_push("git stash push") and not is_push("echo 'the git commands ... a push'") and not is_push("git status")
    L = {"o~r@5": {"repo": "O/R", "head": "feat"}, "o~r@6": {"repo": "o/r", "head": "other"}}
    assert matches(L, "o/r", "feat") == ["o~r@5"] and matches(L, "o/r", "main") == [] and matches(L, None, "feat") == []
    main()
