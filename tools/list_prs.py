"""Write the Review Room's pull request picker lists.

usage: python3 -I list_prs.py OUT_DIR [--recent OWNER/REPO ...] [--pinned OWNER/REPO ...]

Writes OUT_DIR/catalog.json -> catalog/lists in the page's database:
  repos:   pinned repos first, then recent ones, each with its open pull requests
  waiting: open pull requests that ask for the user's review, from every repository
and prints one line per repo, plus NOTE/WARN lines to pass on to the user.
Without --recent, the 5 repositories the user pushed to most recently come from
`gh api user/repos`; a cloud session can't call that, so it passes --recent.
Needs `gh` signed in.
"""
import datetime, json, os, subprocess, sys

RECENT = 5
MAX_PRS = 100


class GhError(Exception):
    pass


def gh(path, *args):
    p = subprocess.run(["gh", "api", *args, path], capture_output=True, text=True)
    if p.returncode:
        msg = (p.stderr or p.stdout).strip().splitlines()
        raise GhError(msg[-1] if msg else "gh exited with %d" % p.returncode)
    return json.loads(p.stdout)


def pr_row(p, repo):
    return {"repo": repo, "number": p["number"], "title": p["title"],
            "author": (p.get("user") or {}).get("login", ""),
            "updatedAt": p.get("updated_at", ""), "draft": bool(p.get("draft")),
            "url": p.get("html_url", "")}


def repo_order(recent, pinned):
    """Pinned first, then recent; each repo once, compared without case."""
    out, seen, rec = [], set(), {r.lower() for r in recent}
    for name, pin in [(r, True) for r in pinned] + [(r, False) for r in recent]:
        if name.lower() not in seen:
            seen.add(name.lower())
            out.append({"name": name, "pinned": pin, "recent": name.lower() in rec})
    return out


def parse_args(argv):
    out, recent, pinned, cur = None, None, [], None
    for a in argv:
        if a in ("--recent", "--pinned"):
            cur = a
            if a == "--recent":
                recent = recent or []
        elif cur == "--recent":
            recent.append(a)
        elif cur == "--pinned":
            pinned.append(a)
        elif out is None:
            out = a
        else:
            sys.exit(__doc__)
    if out is None:
        sys.exit(__doc__)
    return out, recent, pinned


def main(out, recent, pinned):
    if recent is None:
        try:
            recent = [r["full_name"] for r in gh(f"user/repos?sort=pushed&per_page={RECENT}")]
        except GhError as e:
            print(f"WARN: couldn't list your recent repositories ({e}); pass them with --recent")
            recent = []
    repos = repo_order(recent[:RECENT], pinned)
    for r in repos:
        try:
            prs = gh(f"repos/{r['name']}/pulls?state=open&sort=updated&direction=desc&per_page={MAX_PRS}")
            r["prs"] = [pr_row(p, p["base"]["repo"]["full_name"]) for p in prs]
            if prs:
                r["name"] = prs[0]["base"]["repo"]["full_name"]  # as GitHub spells it
            if len(prs) == MAX_PRS:
                print(f"NOTE: {r['name']}: showing the {MAX_PRS} most recently updated open pull requests")
        except GhError as e:
            r["prs"], r["error"] = [], str(e)[:200]
            print(f"WARN: {r['name']}: couldn't list its pull requests ({e})")
        print(f"repo\t{len(r['prs'])}\t{'pinned' if r['pinned'] else 'recent'}\t{r['name']}")
    waiting = []
    try:
        res = gh("search/issues", "-X", "GET", "-f", "q=is:open is:pr review-requested:@me archived:false",
                 "-f", "sort=updated", "-f", "per_page=50")
        for it in res.get("items", []):
            repo = it["repository_url"].split("/repos/", 1)[-1]
            waiting.append(pr_row(it, repo))
        print(f"waiting\t{len(waiting)}")
    except GhError as e:
        print(f"WARN: couldn't search for pull requests waiting for your review ({e})")
    os.makedirs(out, exist_ok=True)
    doc = {"updatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
           "repos": repos, "waiting": waiting}
    json.dump(doc, open(f"{out}/catalog.json", "w"))
    print(f"wrote\t{out}/catalog.json\t{len(json.dumps(doc))} bytes")


if __name__ == "__main__":
    assert [r["name"] for r in repo_order(["a/x", "B/y"], ["b/Y", "c/z"])] == ["b/Y", "c/z", "a/x"]
    assert [r["recent"] for r in repo_order(["a/x", "B/y"], ["b/Y", "c/z"])] == [True, False, True]
    assert parse_args(["o", "--recent", "a/b", "--pinned", "c/d"]) == ("o", ["a/b"], ["c/d"])
    assert parse_args(["o"]) == ("o", None, [])
    main(*parse_args(sys.argv[1:]))
