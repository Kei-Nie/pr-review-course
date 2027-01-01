#!/usr/bin/env python3
"""课程验收程序：检查架构扫描员画的项目地图（architecture.json）。

只用 Python 自带的库，只读 GitHub，不改任何文件。查四件事：
  1. 地图该写的内容一样不少
  2. 仓库和版本号是真的
  3. 地图里提到的每个文件和文件夹都真的存在（以 GitHub 上这个版本为准）
  4. 没读过的文件不能当成依据

用法：
  python3 verify_architecture.py --map review-agents/maps/spendary4/architecture.json
  python3 verify_architecture.py --map <地图> --repo-url https://github.com/Kei-Nie/spendary4

地图格式（字段名必须一致，可以多写别的字段）：
{
  "repo_url": "https://github.com/<owner>/<repo>",
  "scan_commit_sha": "<40 位版本号>",
  "overview": {"purpose": "项目做什么", "tech_stack": ["React", "..."]},
  "directories": [{"path": "src", "purpose": "..."}],
  "modules": [{"name": "记账逻辑", "purpose": "...", "paths": ["src/ledger.js"],
               "tests": ["src/ledger.test.js"]}],
  "testing": {"commands": ["npm test"], "ci_workflows": [".github/workflows/ci.yml"]},
  "coverage": {"total_files": 26, "inspected_files": ["..."], "not_inspected": ["..."],
               "unclear": ["没看清的地方，没有就写 []"]}
}
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from typing import Any, List, Optional, Set, Tuple

SHA_RE = re.compile(r"^[0-9a-f]{40}$")
REPO_RE = re.compile(r"^https://github\.com/([^/\s]+)/([^/\s]+?)(?:\.git)?/?$")
UNCLEAR_WORDS = ("没看清", "没读", "未读", "不确定", "unclear")


class Report:
    def __init__(self) -> None:
        self.passed = 0
        self.failed = 0

    def group(self, title: str) -> None:
        print(f"\n=== {title} ===")

    def check(self, ok: bool, label: str, detail: str = "") -> bool:
        if ok:
            self.passed += 1
            print(f"  [PASS] {label}")
        else:
            self.failed += 1
            print(f"  [FAIL] {label}" + (f"：{detail}" if detail else ""))
        return ok


def github_token() -> Optional[str]:
    token = os.environ.get("GITHUB_TOKEN")
    if token:
        return token.strip()
    try:
        out = subprocess.run(["gh", "auth", "token"], capture_output=True, text=True, timeout=10)
        return out.stdout.strip() or None
    except (OSError, subprocess.SubprocessError):
        return None


def gh_get(path: str, token: Optional[str]) -> Tuple[int, Any]:
    req = urllib.request.Request(f"https://api.github.com{path}")
    req.add_header("Accept", "application/vnd.github+json")
    req.add_header("User-Agent", "pr-review-course-verifier")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        return err.code, None


def norm(path: Any) -> Optional[str]:
    if not isinstance(path, str) or not path.strip():
        return None
    return path.strip().rstrip("/")


def text_ok(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def str_list(value: Any) -> List[str]:
    if not isinstance(value, list):
        return []
    return [v for v in value if isinstance(v, str)]


def check_fields(m: dict, r: Report) -> None:
    r.group("1. 该写的内容一样不少")
    r.check(text_ok(m.get("repo_url")), "写了仓库地址 repo_url")
    r.check(isinstance(m.get("scan_commit_sha"), str) and bool(SHA_RE.match(m["scan_commit_sha"])),
            "写了 40 位版本号 scan_commit_sha")
    ov = m.get("overview") if isinstance(m.get("overview"), dict) else {}
    r.check(text_ok(ov.get("purpose")), "写了项目是做什么的 overview.purpose")
    r.check(len(str_list(ov.get("tech_stack"))) > 0, "写了用了什么技术 overview.tech_stack")
    dirs = m.get("directories")
    r.check(isinstance(dirs, list) and len(dirs) > 0
            and all(isinstance(d, dict) and norm(d.get("path")) and text_ok(d.get("purpose")) for d in dirs),
            "列了有哪些文件夹 directories（每项有 path 和 purpose）")
    mods = m.get("modules")
    good_mods = isinstance(mods, list) and len(mods) > 0 and all(
        isinstance(x, dict) and text_ok(x.get("name")) and text_ok(x.get("purpose"))
        and len(str_list(x.get("paths"))) > 0 and isinstance(x.get("tests"), list)
        for x in mods)
    r.check(good_mods, "分成了哪几块 modules（每块有 name、purpose、paths、tests）")
    t = m.get("testing") if isinstance(m.get("testing"), dict) else {}
    r.check(isinstance(t.get("commands"), list) and isinstance(t.get("ci_workflows"), list),
            "写了测试怎么跑、有哪些自动检查 testing.commands / testing.ci_workflows")
    c = m.get("coverage") if isinstance(m.get("coverage"), dict) else {}
    r.check(isinstance(c.get("total_files"), int) and isinstance(c.get("inspected_files"), list)
            and isinstance(c.get("not_inspected"), list) and isinstance(c.get("unclear"), list),
            "写了一共多少文件、读了哪些、没读哪些、哪里没看清 coverage")


def check_repo(m: dict, expected: Optional[str], token: Optional[str], r: Report) -> Optional[Tuple[str, str, str]]:
    r.group("2. 仓库和版本号是真的")
    match = REPO_RE.match(str(m.get("repo_url", "")).strip())
    if not r.check(bool(match), "仓库地址格式正确", str(m.get("repo_url"))):
        return None
    owner, repo = match.group(1), match.group(2)
    if expected:
        em = REPO_RE.match(expected.strip())
        r.check(bool(em) and (em.group(1).lower(), em.group(2).lower()) == (owner.lower(), repo.lower()),
                "和要检查的仓库是同一个", f"地图写的是 {owner}/{repo}")
    sha = str(m.get("scan_commit_sha", ""))
    status, _ = gh_get(f"/repos/{owner}/{repo}", token)
    if status != 200:
        r.check(False, "GitHub 上有这个仓库", f"HTTP {status}")
        return None
    r.check(True, f"GitHub 上有这个仓库（{owner}/{repo}）")
    status, _ = gh_get(f"/repos/{owner}/{repo}/commits/{sha}", token)
    if not r.check(status == 200, f"这个仓库里有这个版本（{sha[:7]}）", f"HTTP {status}"):
        return None
    return owner, repo, sha


def collect_paths(m: dict) -> List[Tuple[str, str]]:
    found: List[Tuple[str, str]] = []

    def add(where: str, value: Any) -> None:
        p = norm(value)
        if p:
            found.append((where, p))

    for i, d in enumerate(m.get("directories") or []):
        if isinstance(d, dict):
            add(f"directories[{i}].path", d.get("path"))
    for i, x in enumerate(m.get("modules") or []):
        if isinstance(x, dict):
            for j, p in enumerate(str_list(x.get("paths"))):
                add(f"modules[{i}].paths[{j}]", p)
            for j, p in enumerate(str_list(x.get("tests"))):
                add(f"modules[{i}].tests[{j}]", p)
    t = m.get("testing") if isinstance(m.get("testing"), dict) else {}
    for j, p in enumerate(str_list(t.get("ci_workflows"))):
        add(f"testing.ci_workflows[{j}]", p)
    c = m.get("coverage") if isinstance(m.get("coverage"), dict) else {}
    for key in ("inspected_files", "not_inspected"):
        for j, p in enumerate(str_list(c.get(key))):
            add(f"coverage.{key}[{j}]", p)
    return found


def check_paths(m: dict, where: Tuple[str, str, str], token: Optional[str], r: Report) -> None:
    owner, repo, sha = where
    r.group("3. 提到的文件和文件夹都真的存在")
    status, tree = gh_get(f"/repos/{owner}/{repo}/git/trees/{sha}?recursive=1", token)
    if status != 200 or not isinstance(tree, dict):
        r.check(False, "读到这个版本的文件清单", f"HTTP {status}")
        return
    if tree.get("truncated"):
        print("  [注意] 仓库太大，GitHub 只给了部分清单，找不到的路径可能是误报")
    files: Set[str] = {e["path"] for e in tree.get("tree", []) if e.get("type") == "blob"}
    dirs: Set[str] = {e["path"] for e in tree.get("tree", []) if e.get("type") == "tree"}
    paths = collect_paths(m)
    bad = [(w, p) for w, p in paths if p not in files and p not in dirs]
    for w, p in bad[:30]:
        r.check(False, f"{w}", f"找不到 {p}")
    if len(bad) > 30:
        print(f"  …… 另有 {len(bad) - 30} 个找不到的路径没列出")
    r.check(not bad, f"地图里的 {len(paths)} 个路径都存在", f"{len(bad)} 个找不到")
    total = m.get("coverage", {}).get("total_files") if isinstance(m.get("coverage"), dict) else None
    if isinstance(total, int) and total > len(files):
        r.check(False, "文件总数合理", f"写了 {total} 个，仓库这个版本只有 {len(files)} 个文件")

    r.group("4. 没读过的文件不能当成依据")
    c = m.get("coverage") if isinstance(m.get("coverage"), dict) else {}
    inspected = {norm(p) for p in str_list(c.get("inspected_files"))}
    inspected.discard(None)
    not_read = {norm(p) for p in str_list(c.get("not_inspected"))} & inspected
    r.check(not not_read, "同一个文件不会既算读过又算没读", "、".join(sorted(not_read))[:200])
    problems = []
    for i, x in enumerate(m.get("modules") or []):
        if not isinstance(x, dict):
            continue
        if any(w in str(x.get("purpose", "")) for w in UNCLEAR_WORDS):
            continue
        for p in (norm(v) for v in str_list(x.get("paths"))):
            if not p:
                continue
            if p in files and p not in inspected:
                problems.append(f"modules[{i}] 用了没读过的 {p}")
            elif p in dirs and not any(f.startswith(p + "/") for f in inspected):
                problems.append(f"modules[{i}] 的文件夹 {p} 里一个文件都没读")
    for msg in problems[:20]:
        r.check(False, msg, "没读过就写「没看清」")
    r.check(not problems, "每一块都有读过的文件作依据（没读的写了「没看清」）", f"{len(problems)} 处")


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="检查架构扫描员画的项目地图")
    ap.add_argument("--map", required=True, help="architecture.json 的路径")
    ap.add_argument("--repo-url", help="要检查的仓库地址（可选）")
    args = ap.parse_args(argv)
    try:
        with open(args.map, encoding="utf-8") as fh:
            m = json.load(fh)
    except (OSError, json.JSONDecodeError) as err:
        print(f"打不开地图：{err}")
        return 2
    if not isinstance(m, dict):
        print("地图最外层必须是一个 JSON 对象")
        return 2
    r = Report()
    print(f"检查地图：{args.map}")
    check_fields(m, r)
    token = github_token()
    where = check_repo(m, args.repo_url, token, r)
    if where:
        check_paths(m, where, token, r)
    print("\n" + "-" * 40)
    print(f"结果：{r.passed} 通过，{r.failed} 失败")
    return 0 if r.failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
