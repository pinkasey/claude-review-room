"""Write one pull request's data for the Review Room page.

usage: python3 -I load_pr.py OWNER/REPO NUMBER OUT_DIR

Writes, for the page's database:
  OUT_DIR/prs/<key>.json      -> prs/<key>              (meta; `steps` is empty: Claude writes the tour)
  OUT_DIR/files/<id>.json     -> prs/<key>/files/<id>   (path, status, patch, content at the PR head, added lines)
and prints the key (owner~repo@number), one line per file, and NOTE/WARN lines to pass on to the user.
Needs `gh` signed in.
"""
import base64, datetime, json, os, re, subprocess, sys
from urllib.parse import quote

MAX_CONTENT = 400_000  # keeps each file document well under the 1 MiB batch limit


def gh(path):
    return json.loads(subprocess.check_output(["gh", "api", path]))


def added_lines(patch):
    """New-file line numbers of '+' lines in a unified diff."""
    out, n = [], 0
    for line in (patch or "").split("\n"):
        m = re.match(r"@@ -\d+(?:,\d+)? \+(\d+)", line)
        if m:
            n = int(m.group(1))
        elif line.startswith("+"):
            out.append(n)
            n += 1
        elif not line.startswith("-") and not line.startswith("\\"):
            n += 1
    return out


def pr_key(repo, number):
    return repo.lower().replace("/", "~") + "@" + str(number)


def main(repo, number, out):
    pr = gh(f"repos/{repo}/pulls/{number}")
    repo = pr["base"]["repo"]["full_name"]  # as GitHub spells it, so one PR always gets one key
    files = gh(f"repos/{repo}/pulls/{number}/files?per_page=100")
    key = pr_key(repo, number)
    os.makedirs(f"{out}/prs", exist_ok=True)
    os.makedirs(f"{out}/files", exist_ok=True)
    meta = {
        "repo": repo, "number": int(number), "title": pr["title"], "url": pr["html_url"],
        "head": pr["head"]["ref"], "summary": (pr.get("body") or "")[:6000],
        "loadedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "steps": [],
    }
    json.dump(meta, open(f"{out}/prs/{key}.json", "w"))
    print("key\t" + key)
    if len(files) == 100:
        print("NOTE: only the first 100 changed files were loaded")
    for i, f in enumerate(files):
        content = ""
        if f["status"] != "removed":
            c = gh(f"repos/{repo}/contents/{quote(f['filename'])}?ref={pr['head']['sha']}")
            if c.get("encoding") != "base64":
                print(f"WARN: {f['filename']}: GitHub didn't send its content (too large); the page shows it empty")
            content = base64.b64decode(c.get("content", "")).decode("utf-8", "replace")
            if len(content) > MAX_CONTENT:
                print(f"WARN: {f['filename']}: content left out ({len(content)} characters); the page shows it empty")
                content = ""
        if "patch" not in f:
            print(f"WARN: {f['filename']}: GitHub sent no diff (binary or too large)")
        doc = {"path": f["filename"], "status": f["status"], "patch": f.get("patch", ""),
               "content": content, "added": added_lines(f.get("patch"))}
        json.dump(doc, open(f"{out}/files/f{i:03d}.json", "w"))
        print(f"f{i:03d}\t{len(content)}\t{f['filename']}")


if __name__ == "__main__":
    assert added_lines("@@ -1,2 +1,3 @@\n a\n+b\n c") == [2]
    assert added_lines("@@ -0,0 +1,2 @@\n+x\n+y") == [1, 2]
    assert pr_key("O/R", 5) == "o~r@5"
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
