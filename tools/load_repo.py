"""Write a repository tour's data for the Review Room page: the file list, and the files the tour needs.

usage: python3 -I load_repo.py OWNER/REPO SLUG OUT_DIR [--ref REF] PATH...

REF is a branch, tag or commit (default: the repository's default branch). Writes, for the page's database:
  OUT_DIR/prs/<key>.json      -> prs/<key>              (meta; Claude fills `title`, `prompt`, `follow`, `steps`, `tourSha`)
  OUT_DIR/tree/<n>.json       -> prs/<key>/tree/<n>     (every file path with its size, for the page's file list)
  OUT_DIR/files/<id>.json     -> prs/<key>/files/<id>   (path, content at the commit; the files loaded now)
and prints the key (owner~repo@tour-<slug>), the sha, one line per loaded file, and NOTE/WARN lines to pass on.
To load one more file into an existing tour, run it with --ref <the tour's sha> and write only files/<id>.json.
Needs `gh` signed in.
"""
import base64, datetime, hashlib, json, os, re, sys
from urllib.parse import quote

sys.dont_write_bytecode = True  # no __pycache__ in the plugin folder
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves the script's folder off the path
from load_pr import MAX_CONTENT, gh

BUDGET_FILES, BUDGET_CHARS = 40, 2_000_000  # past this the page gets slow; load the rest on demand
CHUNK = 200_000  # characters of paths per tree document


def tour_key(repo, slug):
    return repo.lower().replace("/", "~") + "@tour-" + slug


def file_id(path):
    """The same id for the same path, so a file loaded on demand never collides with another."""
    return "p" + hashlib.sha1(path.encode()).hexdigest()[:12]


def chunks(entries):
    out, cur, size = [], [], 0
    for e in entries:
        if cur and size + len(e[0]) > CHUNK:
            out.append(cur)
            cur, size = [], 0
        cur.append(e)
        size += len(e[0]) + 12
    return out + ([cur] if cur else [])


def main(repo, slug, out, ref, paths):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,39}", slug):
        sys.exit("SLUG: lower-case letters, digits and dashes, at most 40")
    info = gh(f"repos/{repo}")
    repo = info["full_name"]
    ref = ref or info["default_branch"]
    sha = gh(f"repos/{repo}/commits/{quote(ref, safe='')}")["sha"]
    tree = gh(f"repos/{repo}/git/trees/{sha}?recursive=1")
    blobs = sorted([t["path"], t.get("size", 0)] for t in tree["tree"] if t["type"] == "blob")
    key = tour_key(repo, slug)
    for d in ("prs", "tree", "files"):
        os.makedirs(f"{out}/{d}", exist_ok=True)
    meta = {
        "kind": "tour", "repo": repo, "slug": slug, "title": "", "prompt": "", "ref": ref, "sha": sha,
        "url": f"https://github.com/{repo}/tree/{sha}", "follow": False, "summary": "",
        "loadedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(), "steps": [],
    }
    json.dump(meta, open(f"{out}/prs/{key}.json", "w"))
    for i, c in enumerate(chunks(blobs)):
        json.dump({"paths": c}, open(f"{out}/tree/t{i:03d}.json", "w"))
    print("key\t" + key)
    print("sha\t" + sha)
    if tree.get("truncated"):
        print("NOTE: GitHub cut the file list short (a very large repository); some files are missing from the page's list")
    sizes = dict(map(tuple, blobs))
    total = 0
    for p in paths:
        if p not in sizes:
            print(f"WARN: {p}: no such file at {sha[:7]}; skipped")
            continue
        c = gh(f"repos/{repo}/contents/{quote(p)}?ref={sha}")
        content = base64.b64decode(c.get("content", "")).decode("utf-8", "replace") if c.get("encoding") == "base64" else ""
        if c.get("encoding") != "base64":
            print(f"WARN: {p}: GitHub didn't send its content (too large); the page shows it empty")
        elif "\0" in content:
            print(f"WARN: {p}: binary; the page shows it empty")
            content = ""
        elif len(content) > MAX_CONTENT:
            print(f"WARN: {p}: content left out ({len(content)} characters); the page shows it empty")
            content = ""
        total += len(content)
        fid = file_id(p)
        json.dump({"path": p, "status": "unchanged", "patch": "", "content": content, "added": []}, open(f"{out}/files/{fid}.json", "w"))
        print(f"{fid}\t{len(content)}\t{p}")
    if len(paths) > BUDGET_FILES or total > BUDGET_CHARS:
        print(f"WARN: {len(paths)} files, {total} characters: more than the page handles well ({BUDGET_FILES} files, {BUDGET_CHARS} characters); load fewer now and the rest on demand")


if __name__ == "__main__":
    assert tour_key("O/R", "devops") == "o~r@tour-devops"
    assert file_id("a/b.py") == file_id("a/b.py") != file_id("a/c.py")
    assert [len(c) for c in chunks([["x" * 150_000, 1]] * 3)] == [1, 1, 1]
    args = sys.argv[1:]
    ref = None
    if "--ref" in args:
        i = args.index("--ref")
        ref = args[i + 1]
        del args[i:i + 2]
    if len(args) < 3:
        sys.exit(__doc__)
    main(args[0], args[1], args[2], ref, args[3:])
