"""Fail unless the diff adds at least one list item ("- ...") inside ## [Unreleased].

Usage: python .github/scripts/check_changelog.py BASE_SHA
Positions come from the diff's hunk headers, so an entry added under an older
release fails even if the same text also appears under Unreleased.
"""
import re
import subprocess
import sys

base = sys.argv[1]
path = "CHANGELOG.md"
diff = subprocess.run(["git", "diff", "-U0", f"{base}...HEAD", "--", path],
                      check=True, capture_output=True, text=True).stdout
if not diff:
    print(f"::error file={path}::Add an entry under ## [Unreleased] in {path}, or label the PR skip-changelog.")
    sys.exit(1)

lines = open(path, encoding="utf-8").read().splitlines()
start = next((i for i, line in enumerate(lines, 1) if line.startswith("## [Unreleased]")), None)
if start is None:
    print(f"::error file={path}::{path} has no ## [Unreleased] section.")
    sys.exit(1)
end = next((i for i, line in enumerate(lines, 1) if i > start and line.startswith("## [")), len(lines) + 1)

added = []  # (line number in the new file, text)
new_line = 0
for row in diff.splitlines():
    hunk = re.match(r"@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@", row)
    if hunk:
        new_line = int(hunk.group(1))
    elif row.startswith("+") and not row.startswith("+++"):
        added.append((new_line, row[1:]))
        new_line += 1
    elif row.startswith(" "):
        new_line += 1

entries = [(n, text) for n, text in added if text.startswith("- ")]
inside = [(n, text) for n, text in entries if start < n < end]
if inside:
    for n, text in inside:
        print(f"Entry under Unreleased (line {n}): {text}")
    sys.exit(0)
if entries:
    print(f"::error file={path},line={entries[0][0]}::Put the new entry under ## [Unreleased], not under an older release.")
else:
    print(f"::error file={path}::Add a list item (- ...) under ## [Unreleased]; headings alone do not count.")
sys.exit(1)
