"""Unit tests for the plugin's Python helpers. Run: python3 -m unittest discover tests"""
import os, sys, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path[:0] = [os.path.join(ROOT, "tools"), os.path.join(ROOT, "hooks")]
sys.dont_write_bytecode = True

from load_pr import added_lines, pr_key
from load_repo import tour_key, file_id, chunks, CHUNK
from list_prs import pr_row, repo_order, parse_args
from after_push import repo_of, is_push, matches, message


class LoadPr(unittest.TestCase):
    def test_added_lines(self):
        patch = "@@ -1,3 +1,4 @@\n a\n-b\n+B\n+C\n c\n\\ No newline at end of file\n@@ -10 +11,2 @@\n x\n+y"
        self.assertEqual(added_lines(patch), [2, 3, 12])

    def test_added_lines_empty(self):
        self.assertEqual(added_lines(None), [])

    def test_pr_key(self):
        self.assertEqual(pr_key("Acme/Shop", 42), "acme~shop@42")


class LoadRepo(unittest.TestCase):
    def test_tour_key(self):
        self.assertEqual(tour_key("Acme/Shop", "intro"), "acme~shop@tour-intro")

    def test_file_id_stable(self):
        self.assertEqual(file_id("a.py"), file_id("a.py"))
        self.assertNotEqual(file_id("a.py"), file_id("b.py"))
        self.assertRegex(file_id("a.py"), r"^p[0-9a-f]{12}$")

    def test_chunks_split_and_keep_all(self):
        entries = [("x" * 1000, 1)] * 500  # ~506k chars -> several chunks
        out = chunks(entries)
        self.assertGreater(len(out), 1)
        self.assertEqual(sum(map(len, out)), 500)
        self.assertEqual(chunks([]), [])


class ListPrs(unittest.TestCase):
    def test_pr_row(self):
        r = pr_row({"number": 3, "title": "T", "user": None, "draft": None}, "a/b")
        self.assertEqual(r, {"repo": "a/b", "number": 3, "title": "T", "author": "", "updatedAt": "", "draft": False, "url": ""})

    def test_repo_order(self):
        out = repo_order(["a/x", "B/y"], ["b/Y", "c/z"])
        self.assertEqual([(o["name"], o["pinned"], o["recent"]) for o in out],
                         [("b/Y", True, True), ("c/z", True, False), ("a/x", False, True)])

    def test_parse_args(self):
        self.assertEqual(parse_args(["out", "--recent", "a/b", "--pinned", "c/d"]), ("out", ["a/b"], ["c/d"]))
        self.assertEqual(parse_args(["out"]), ("out", None, []))
        with self.assertRaises(SystemExit):
            parse_args([])


class AfterPush(unittest.TestCase):
    def test_repo_of(self):
        self.assertEqual(repo_of("git@github.com:Acme/Shop.git"), "acme/shop")
        self.assertEqual(repo_of("http://127.0.0.1:1/git/acme/shop"), "acme/shop")
        self.assertIsNone(repo_of(""))

    def test_is_push(self):
        self.assertTrue(is_push("git push -u origin x"))
        self.assertTrue(is_push("cd r && git -C /r push"))
        self.assertFalse(is_push('echo "git push"'))
        self.assertFalse(is_push("git pushx"))

    def test_matches_and_message(self):
        loaded = {"acme~shop@4": {"repo": "Acme/Shop", "head": "f"}, "acme~shop@5": {"repo": "acme/shop", "head": "g"}}
        self.assertEqual(matches(loaded, "acme/shop", "f"), ["acme~shop@4"])
        self.assertEqual(matches(loaded, None, "f"), [])
        self.assertIn("acme/shop#4", message(["acme~shop@4"]))


if __name__ == "__main__":
    unittest.main()
