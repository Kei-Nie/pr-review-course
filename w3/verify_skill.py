#!/usr/bin/env python3
"""Black-box verifier for Week 3 Step 1 Skill (`skills/large-repo-context/`).

Uses ONLY the Python 3 standard library (no third-party packages required).
Verifies:
  1. SKILL.md structure, 4 required sections, script syntax, --help, safety
  2. extract_skeleton.py full + incremental scan on Kei-Nie/spendary4
  3. fetch_pr_packet.py guardrails + spendary4 #2 + flask #6096 (>16KB slice & CI workflow)
  4. inspect_repo_file.py lookup, automatic ledger, and path-traversal rejection

Usage:
  python3 verify_skill.py
  python3 verify_skill.py --skill-dir skills/large-repo-context
  python3 verify_skill.py --offline
"""

from __future__ import annotations

import argparse
import ast
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

SHA40_RE = re.compile(r"^[0-9a-f]{40}$")
NUMBERED_LINE_RE = re.compile(r"^\d+\t", re.MULTILINE)
HARDCODED_TOKEN_RE = re.compile(r"\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b")

SPENDARY_REPO = "https://github.com/Kei-Nie/spendary4"
SPENDARY_PR2 = "https://github.com/Kei-Nie/spendary4/pull/2"
FLASK_REPO = "https://github.com/pallets/flask"
FLASK_PR6096 = "https://github.com/pallets/flask/pull/6096"

REQUIRED_SCRIPTS = (
    "extract_skeleton.py",
    "fetch_pr_packet.py",
    "inspect_repo_file.py",
)

SECTION_KEYWORDS: List[Tuple[str, Tuple[str, ...]]] = [
    ("触发条件（何时用/不用）", ("触发", "何时用", "何时启用", "适用场景", "trigger")),
    ("工作流程（步骤）", ("步骤", "流程", "workflow")),
    ("硬红线（不能做什么）", ("红线", "不能做", "禁止", "只读", "guardrail")),
    ("过关标准（怎么算做好）", ("过关", "验收", "标准", "校验", "verification")),
]


class Reporter:
    def __init__(self) -> None:
        self.passed = 0
        self.failed = 0

    def group(self, title: str) -> None:
        print(f"\n=== {title} ===")

    def ok(self, label: str, detail: str = "") -> None:
        self.passed += 1
        suffix = f"（{detail}）" if detail else ""
        print(f"  [PASS] {label}{suffix}")

    def fail(self, label: str, reason: str, hint: str = "") -> None:
        self.failed += 1
        print(f"  [FAIL] {label}: {reason}")
        if hint:
            print(f"         建议：{hint}")

    def skip(self, label: str, reason: str) -> None:
        print(f"  [SKIP] {label}（{reason}）")

    def summary(self) -> int:
        print("\n----------------------------------------")
        print(f"结果：{self.passed} 通过，{self.failed} 失败")
        if self.failed == 0:
            print("全部通过！你的 Skill 和 3 个脚本已满足第 3 周与第 4 周接口要求。")
            return 0
        print("有未通过项：把上面的 [FAIL] 报错直接贴给 Codex 修复，再重跑本脚本。")
        return 1


def parse_frontmatter(text: str) -> Tuple[Optional[Dict[str, str]], str]:
    """Parse minimal YAML frontmatter (key: value) from SKILL.md."""
    normalized = text.replace("\r\n", "\n")
    if not normalized.startswith("---\n"):
        return None, normalized
    end_idx = normalized.find("\n---\n", 4)
    if end_idx == -1:
        return None, normalized
    fm_block = normalized[4:end_idx]
    body = normalized[end_idx + 5 :]
    meta: Dict[str, str] = {}
    current_key: Optional[str] = None
    for raw_line in fm_block.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if ":" in raw_line and not raw_line.startswith((" ", "\t")):
            key, val = raw_line.split(":", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if val in (">", "|", ">-", "|-"):
                meta[key] = ""
            else:
                meta[key] = val
            current_key = key
        elif current_key:
            meta[current_key] = (meta[current_key] + " " + line).strip()
    return meta, body


def _has_git_clone_call(tree: ast.AST) -> bool:
    """Detect actual subprocess/os calls invoking `git clone`."""
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        func_name = ""
        if isinstance(node.func, ast.Attribute):
            func_name = node.func.attr
        elif isinstance(node.func, ast.Name):
            func_name = node.func.id
        if func_name not in {
            "run",
            "Popen",
            "call",
            "check_call",
            "check_output",
            "system",
            "popen",
        }:
            continue
        if not node.args:
            continue
        first = node.args[0]
        if isinstance(first, (ast.List, ast.Tuple)):
            items = [
                elt.value.lower()
                for elt in first.elts
                if isinstance(elt, ast.Constant) and isinstance(elt.value, str)
            ]
            if len(items) >= 2 and items[0].endswith("git") and "clone" in items[1:3]:
                return True
        elif isinstance(first, ast.Constant) and isinstance(first.value, str):
            if re.search(r"\bgit\s+clone\b", first.value.lower()):
                return True
    return False


def run_cmd(cmd: Sequence[str], timeout: int = 120) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        list(cmd),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
    )


def _short_err(proc: subprocess.CompletedProcess[str]) -> str:
    msg = (proc.stderr or proc.stdout or "").strip().splitlines()
    if not msg:
        return f"退出码 {proc.returncode}"
    return f"退出码 {proc.returncode} | {msg[-1][:180]}"


def check_group_1_structure(skill_dir: Path, rep: Reporter) -> bool:
    rep.group("第 1 组｜SKILL.md 结构与脚本基础检查（离线）")
    skill_md = skill_dir / "SKILL.md"
    scripts_dir = skill_dir / "scripts"

    if not skill_dir.is_dir():
        rep.fail("Skill 目录存在", f"未找到目录 {skill_dir}", "确认在工作区根目录运行，或用 --skill-dir 指定路径。")
        return False

    if not skill_md.is_file():
        rep.fail("SKILL.md 存在", f"未找到 {skill_md}", "先完成第 1 步第 4 小节编写 SKILL.md。")
    else:
        raw = skill_md.read_text(encoding="utf-8", errors="replace")
        meta, body = parse_frontmatter(raw)
        if meta is None:
            rep.fail(
                "SKILL.md 头部名片（frontmatter）",
                "开头缺少 --- ... --- YAML 头信息",
                "在文件顶部加上 name 和 description 字段，并用 --- 包裹。",
            )
        else:
            name = meta.get("name", "").strip()
            desc = meta.get("description", "").strip()
            if name and len(desc) >= 30:
                rep.ok("SKILL.md 头部名片（frontmatter）", f"name={name}, desc={len(desc)} 字符")
            else:
                rep.fail(
                    "SKILL.md 头部名片（frontmatter）",
                    f"name={name!r}，description 长度={len(desc)}（需非空且 >=30 字符）",
                    "把 description 写清楚：用于多文件仓库与 >16KB 大文件的只读上下文装配。",
                )

        body_lower = body.lower()
        missing_sections = [
            label
            for label, keywords in SECTION_KEYWORDS
            if not any(kw.lower() in body_lower for kw in keywords)
        ]
        if not missing_sections:
            rep.ok("SKILL.md 覆盖 4 个核心模块", "触发 / 步骤 / 红线 / 过关标准")
        else:
            rep.fail(
                "SKILL.md 覆盖 4 个核心模块",
                f"缺少：{'、'.join(missing_sections)}",
                "对照讲义补齐触发条件、四步流程、硬红线和过关标准。",
            )

        missing_refs = [s for s in REQUIRED_SCRIPTS if s not in raw]
        if not missing_refs:
            rep.ok("SKILL.md 引用全部 3 个脚本")
        else:
            rep.fail(
                "SKILL.md 引用全部 3 个脚本",
                f"未提到：{'、'.join(missing_refs)}",
                "在配套脚本表和工作流步骤里写清 3 个脚本的文件名与用途。",
            )

    all_scripts_ok = True
    for name in REQUIRED_SCRIPTS:
        script_path = scripts_dir / name
        if not script_path.is_file():
            rep.fail(f"脚本存在：{name}", f"未找到 {script_path}", f"在 {scripts_dir}/ 下实现 {name}。")
            all_scripts_ok = False
            continue
        source = script_path.read_text(encoding="utf-8", errors="replace")
        try:
            tree = ast.parse(source, filename=str(script_path))
        except SyntaxError as exc:
            rep.fail(f"脚本语法与安全：{name}", f"语法错误：{exc}", "修复 Python 语法错误后重试。")
            all_scripts_ok = False
            continue

        issues: List[str] = []
        if HARDCODED_TOKEN_RE.search(source):
            issues.append("检测到疑似写死的 GitHub Token")
        if _has_git_clone_call(tree):
            issues.append("检测到调用 git clone（要求只读 GitHub API）")
        if issues:
            rep.fail(f"脚本语法与安全：{name}", "；".join(issues), "移除硬编码令牌或 git clone 调用。")
            all_scripts_ok = False
            continue

        try:
            proc = run_cmd([sys.executable, str(script_path), "--help"], timeout=20)
        except subprocess.TimeoutExpired:
            rep.fail(f"脚本 --help：{name}", "运行超时", "检查脚本是否有导入时联网或死循环。")
            all_scripts_ok = False
            continue
        if proc.returncode == 0:
            rep.ok(f"脚本就绪：{name}", "语法 / 安全 / --help 通过")
        else:
            rep.fail(f"脚本 --help：{name}", _short_err(proc), f"确认 {name} 支持 --help 且无缺失依赖。")
            all_scripts_ok = False

    return all_scripts_ok


def check_group_2_skeleton(scripts_dir: Path, tmp_dir: Path, rep: Reporter) -> None:
    rep.group("第 2 组｜extract_skeleton.py 实测（Kei-Nie/spendary4）")
    script = scripts_dir / "extract_skeleton.py"
    if not script.is_file():
        rep.skip("extract_skeleton.py 实测", "脚本不存在")
        return

    full_out = tmp_dir / "skeleton.json"
    inc_out = tmp_dir / "skeleton-inc.json"

    proc = run_cmd([sys.executable, str(script), SPENDARY_REPO, "-o", str(full_out)], timeout=90)
    if proc.returncode != 0 or not full_out.is_file():
        rep.fail(
            "全量扫描 spendary4",
            _short_err(proc),
            "确认命令行支持 `<repo_url> -o <output>` 且已登录 `gh auth status`（防止匿名限流）。",
        )
        return

    try:
        data = json.loads(full_out.read_text(encoding="utf-8"))
    except ValueError as exc:
        rep.fail("全量扫描 JSON 解析", str(exc), "确保输出合法 JSON。")
        return

    sha = data.get("scan_commit_sha")
    tree_paths = data.get("tree_paths")
    cov = data.get("coverage") if isinstance(data.get("coverage"), dict) else {}
    total_files = cov.get("total_files")
    inspected = cov.get("inspected_files")

    errors: List[str] = []
    if data.get("repo_url") != SPENDARY_REPO:
        errors.append(f"repo_url 应为 {SPENDARY_REPO}，实际 {data.get('repo_url')!r}")
    if not isinstance(sha, str) or not SHA40_RE.match(sha):
        errors.append(f"scan_commit_sha 非 40 位十六进制 SHA：{sha!r}")
    if not isinstance(tree_paths, list) or not tree_paths:
        errors.append("tree_paths 必须是非空数组")
    else:
        if any(p == "package-lock.json" or str(p).startswith("node_modules/") for p in tree_paths):
            errors.append("tree_paths 未过滤掉 package-lock.json 或 node_modules/")
    if not isinstance(total_files, int) or total_files < 10:
        errors.append(f"coverage.total_files 异常：{total_files!r}")
    if not isinstance(inspected, list) or not inspected:
        errors.append("coverage.inspected_files 必须是非空数组")
    elif isinstance(tree_paths, list):
        tree_set = set(tree_paths)
        stray = [p for p in inspected if p not in tree_set]
        if stray:
            errors.append(f"inspected_files 含不在 tree_paths 里的路径：{stray[:3]}")

    if errors:
        rep.fail("全量扫描字段校验", "；".join(errors), "对齐必备字段：repo_url / scan_commit_sha / tree_paths / coverage。")
        return
    rep.ok("全量扫描 spendary4", f"sha={sha[:7]}, total={total_files}, inspected={len(inspected)}")

    inc_proc = run_cmd(
        [sys.executable, str(script), SPENDARY_REPO, "-o", str(inc_out), "--prev-snapshot", str(full_out)],
        timeout=90,
    )
    if inc_proc.returncode != 0 or not inc_out.is_file():
        rep.fail("增量扫描（--prev-snapshot）", _short_err(inc_proc), "确认支持 `--prev-snapshot <old.json>`。")
        return

    try:
        inc = json.loads(inc_out.read_text(encoding="utf-8"))
    except ValueError as exc:
        rep.fail("增量扫描 JSON 解析", str(exc))
        return

    inc_errors: List[str] = []
    if inc.get("scan_mode") != "incremental":
        inc_errors.append(f"scan_mode 应为 'incremental'，实际 {inc.get('scan_mode')!r}")
    if inc.get("previous_commit_sha") != sha:
        inc_errors.append(f"previous_commit_sha 未匹配旧扫描 {sha[:7]}")
    if not isinstance(inc.get("changed_files"), list):
        inc_errors.append("changed_files 必须是数组")

    if inc_errors:
        rep.fail("增量扫描字段校验", "；".join(inc_errors))
    else:
        rep.ok("增量扫描（--prev-snapshot）", f"changed_files={len(inc['changed_files'])}")


def check_group_3_negatives(script: Path, tmp_dir: Path, rep: Reporter) -> None:
    cross = run_cmd(
        [
            sys.executable,
            str(script),
            "--repo-url",
            SPENDARY_REPO,
            "--pr-url",
            FLASK_PR6096,
            "--output-dir",
            str(tmp_dir / "neg-cross"),
        ],
        timeout=25,
    )
    if cross.returncode != 0:
        rep.ok("拦截跨仓库 PR 链接")
    else:
        rep.fail("拦截跨仓库 PR 链接", "传入跨仓库链接时返回码仍为 0", "校验每条 PR 的 owner/repo 必须与 --repo-url 一致并报错退出。")

    dup = run_cmd(
        [
            sys.executable,
            str(script),
            "--repo-url",
            SPENDARY_REPO,
            "--pr-url",
            SPENDARY_PR2,
            "--pr-url",
            SPENDARY_PR2,
            "--output-dir",
            str(tmp_dir / "neg-dup"),
        ],
        timeout=25,
    )
    if dup.returncode != 0:
        rep.ok("拦截重复 PR 链接")
    else:
        rep.fail("拦截重复 PR 链接", "重复 PR 链接时返回码仍为 0", "检测到重复 PR 编号时应直接报错退出。")

    six_args = [
        sys.executable,
        str(script),
        "--repo-url",
        SPENDARY_REPO,
        "--output-dir",
        str(tmp_dir / "neg-over5"),
    ]
    for i in range(1, 7):
        six_args.extend(["--pr-url", f"{SPENDARY_REPO}/pull/{i}"])
    over5 = run_cmd(six_args, timeout=25)
    if over5.returncode != 0:
        rep.ok("拦截超过 5 条 PR 链接")
    else:
        rep.fail("拦截超过 5 条 PR 链接", "传入 6 条 PR 链接时返回码仍为 0", "限制单批 1–5 条 PR，超过 5 条应直接报错退出。")


def _check_pr_packet_group3(
    scripts_dir: Path, tmp_dir: Path, rep: Reporter, offline: bool
) -> Optional[Path]:
    rep.group("第 3 组｜fetch_pr_packet.py 护栏与双仓实测（spendary4 #2 + flask #6096）")
    script = scripts_dir / "fetch_pr_packet.py"
    if not script.is_file():
        rep.skip("fetch_pr_packet.py 实测", "脚本不存在")
        return None

    check_group_3_negatives(script, tmp_dir, rep)
    if offline:
        rep.skip("双仓联网打包实测", "已启用 --offline")
        return None

    # 1) Small repo: Kei-Nie/spendary4 PR #2
    spendary_dir = tmp_dir / "spendary"
    proc_s = run_cmd(
        [
            sys.executable,
            str(script),
            "--repo-url",
            SPENDARY_REPO,
            "--pr-url",
            SPENDARY_PR2,
            "--output-dir",
            str(spendary_dir),
        ],
        timeout=90,
    )
    spendary_packet_path = spendary_dir / "pr-2-packet.json"
    manifest_path = spendary_dir / "batch-manifest.json"
    if proc_s.returncode != 0 or not spendary_packet_path.is_file() or not manifest_path.is_file():
        rep.fail(
            "打包 spendary4 #2",
            _short_err(proc_s),
            "确认输出 batch-manifest.json 和 pr-2-packet.json，并已登录 gh。",
        )
        spendary_packet_path = None
    else:
        pkt = json.loads(spendary_packet_path.read_text(encoding="utf-8"))
        errs: List[str] = []
        if pkt.get("repo_url") != SPENDARY_REPO:
            errs.append(f"repo_url={pkt.get('repo_url')!r}")
        if pkt.get("pr_number") != 2:
            errs.append(f"pr_number={pkt.get('pr_number')!r}")
        for k in ("base_sha", "head_sha"):
            if not isinstance(pkt.get(k), str) or not SHA40_RE.match(pkt[k]):
                errs.append(f"{k} 非 40 位 SHA")
        if not isinstance(pkt.get("changed_files"), list) or not pkt["changed_files"]:
            errs.append("changed_files 为空")
        head_src = ((pkt.get("numbered_source") or {}).get("head")) if isinstance(pkt.get("numbered_source"), dict) else {}
        if not isinstance(head_src, dict) or not any(NUMBERED_LINE_RE.search(str(v)) for v in head_src.values()):
            errs.append("numbered_source.head 缺少带行号源码（格式：行号\\t代码）")
        checks = pkt.get("checks") if isinstance(pkt.get("checks"), list) else []
        if not any(isinstance(c, dict) and c.get("is_test_workflow") is True for c in checks):
            errs.append("checks 中未识别出任何测试工作流（is_test_workflow=true）")
        if errs:
            rep.fail("打包 spendary4 #2 字段校验", "；".join(errs))
        else:
            rep.ok("打包 spendary4 #2", f"changed={len(pkt['changed_files'])}, head_files={len(head_src)}, checks={len(checks)}")

    # 2) Large repo: pallets/flask PR #6096 (>16KB slicing + CI workflow distinction)
    flask_dir = tmp_dir / "flask"
    proc_f = run_cmd(
        [
            sys.executable,
            str(script),
            "--repo-url",
            FLASK_REPO,
            "--pr-url",
            FLASK_PR6096,
            "--output-dir",
            str(flask_dir),
        ],
        timeout=120,
    )
    flask_packet_path = flask_dir / "pr-6096-packet.json"
    if proc_f.returncode != 0 or not flask_packet_path.is_file():
        rep.fail("打包 flask #6096", _short_err(proc_f), "确认可访问 pallets/flask 且支持打包 >16KB 大文件。")
    else:
        fpkt = json.loads(flask_packet_path.read_text(encoding="utf-8"))
        base_ok = isinstance(fpkt.get("base_sha"), str) and bool(SHA40_RE.match(fpkt["base_sha"]))
        head_ok = isinstance(fpkt.get("head_sha"), str) and bool(SHA40_RE.match(fpkt["head_sha"]))
        if fpkt.get("pr_number") != 6096 or not base_ok or not head_ok:
            rep.fail("flask #6096 基础锚点", f"pr_number={fpkt.get('pr_number')!r}, base/head SHA 异常")
        else:
            rep.ok("flask #6096 基础锚点", f"base={fpkt['base_sha'][:7]}, head={fpkt['head_sha'][:7]}")

        # Check >16KB slicing on src/flask/app.py
        target = "src/flask/app.py"
        head_src = ((fpkt.get("numbered_source") or {}).get("head")) or {}
        modes = ((fpkt.get("file_context_modes") or {}).get("head")) or {}
        counts = ((fpkt.get("line_counts") or {}).get("head")) or {}
        outlines = ((fpkt.get("file_outlines") or {}).get("head")) or {}
        ranges = ((fpkt.get("included_line_ranges") or {}).get("head")) or {}

        slice_errs: List[str] = []
        app_text = head_src.get(target)
        if not isinstance(app_text, str):
            slice_errs.append(f"numbered_source.head 缺少 {target}")
        else:
            actual_numbered = len(NUMBERED_LINE_RE.findall(app_text))
            total_lines = counts.get(target)
            if modes.get(target) != "windowed":
                slice_errs.append(f"file_context_modes.head[{target}] 应为 'windowed'，实际 {modes.get(target)!r}")
            if not isinstance(total_lines, int) or total_lines <= 1000:
                slice_errs.append(f"line_counts.head[{target}] 应 >1000，实际 {total_lines!r}")
            if actual_numbered >= 600:
                slice_errs.append(f"实际内联 {actual_numbered} 行（>=600），疑似整篇塞入未切片")
            if not isinstance(outlines.get(target), list) or not outlines[target]:
                slice_errs.append(f"file_outlines.head[{target}] 为空")
            app_ranges = ranges.get(target)
            if not (
                isinstance(app_ranges, list)
                and app_ranges
                and all(isinstance(r, list) and len(r) == 2 and all(isinstance(n, int) for n in r) for r in app_ranges)
            ):
                slice_errs.append(f"included_line_ranges.head[{target}] 应为非空 [start, end] 数组")

        if slice_errs:
            rep.fail("flask #6096 大文件切片（src/flask/app.py）", "；".join(slice_errs), "确保 >16KB 文件仅提取大纲与改动函数窗口，不整篇塞入。")
        else:
            actual_numbered = len(NUMBERED_LINE_RE.findall(head_src[target]))
            rep.ok(
                "flask #6096 大文件切片（src/flask/app.py）",
                f"原 {counts[target]} 行 → 切片 {actual_numbered} 行，大纲 {len(outlines[target])} 项",
            )

        # Check workflow CI distinction
        checks = fpkt.get("checks") if isinstance(fpkt.get("checks"), list) else []
        test_checks = [
            c for c in checks
            if isinstance(c, dict)
            and c.get("is_test_workflow") is True
            and (c.get("workflow_name") or c.get("workflow_path"))
        ]
        non_test_checks = [
            c for c in checks
            if isinstance(c, dict) and c.get("is_test_workflow") is False
        ]
        if test_checks and non_test_checks:
            rep.ok(
                "flask #6096 工作流测试识别",
                f"测试检查 {len(test_checks)} 项，非测试检查 {len(non_test_checks)} 项",
            )
        else:
            rep.fail(
                "flask #6096 工作流测试识别",
                f"测试检查={len(test_checks)}（需 >=1 且带 workflow_name/path），非测试检查={len(non_test_checks)}（需 >=1）",
                "拉取 checks 时结合所属 GitHub Actions 工作流名/路径，把 Tests 与 pre-commit/zizmor 区分开。",
            )

    return spendary_packet_path


def check_group_4_inspector(
    scripts_dir: Path, spendary_packet_path: Optional[Path], rep: Reporter
) -> None:
    rep.group("第 4 组｜inspect_repo_file.py 现查、自动记账与越界拒绝")
    script = scripts_dir / "inspect_repo_file.py"
    if not script.is_file():
        rep.skip("inspect_repo_file.py 实测", "脚本不存在")
        return
    if spendary_packet_path is None or not spendary_packet_path.is_file():
        rep.skip("inspect_repo_file.py 实测", "依赖第 3 组的 spendary4 #2 packet 未就绪")
        return

    pkt = json.loads(spendary_packet_path.read_text(encoding="utf-8"))

    # Negative path traversal checks
    for bad_path in ("../../etc/passwd", "/etc/passwd"):
        bad = run_cmd(
            [sys.executable, str(script), "--packet", str(spendary_packet_path), "--path", bad_path, "--outline"],
            timeout=20,
        )
        if bad.returncode != 0:
            rep.ok(f"拒绝越界路径：{bad_path}")
        else:
            rep.fail(f"拒绝越界路径：{bad_path}", "返回码仍为 0", "拒绝包含 .. 或绝对路径的输入。")

    # Positive lookups on src/Sheet.jsx
    p_outline = run_cmd(
        [sys.executable, str(script), "--packet", str(spendary_packet_path), "--path", "src/Sheet.jsx", "--outline"],
        timeout=60,
    )
    if p_outline.returncode == 0 and "Sheet" in p_outline.stdout:
        rep.ok("现查大纲（src/Sheet.jsx --outline）")
    else:
        rep.fail("现查大纲（src/Sheet.jsx --outline）", _short_err(p_outline), "确认输出含 Sheet 符号大纲。")

    p_range = run_cmd(
        [
            sys.executable,
            str(script),
            "--packet",
            str(spendary_packet_path),
            "--path",
            "src/Sheet.jsx",
            "--start-line",
            "1",
            "--end-line",
            "40",
        ],
        timeout=60,
    )
    if p_range.returncode == 0 and NUMBERED_LINE_RE.search(p_range.stdout):
        rep.ok("现查行号段（src/Sheet.jsx 1-40 行）")
    else:
        rep.fail("现查行号段（src/Sheet.jsx 1-40 行）", _short_err(p_range), "确认输出带行号原文（行号\\t代码）。")

    p_search = run_cmd(
        [
            sys.executable,
            str(script),
            "--packet",
            str(spendary_packet_path),
            "--path",
            "src/Sheet.jsx",
            "--search",
            "onDismiss",
        ],
        timeout=60,
    )
    if p_search.returncode == 0 and "onDismiss" in p_search.stdout:
        rep.ok("关键词现查（src/Sheet.jsx --search onDismiss）")
    else:
        rep.fail("关键词现查（src/Sheet.jsx --search onDismiss）", _short_err(p_search))

    # Ledger verification
    ledger_path = spendary_packet_path.parent / "pr-2-lookups.json"
    if not ledger_path.is_file():
        rep.fail("自动记账账本（pr-2-lookups.json）", f"未找到 {ledger_path}", "每次成功现查后把记录追加写入同目录 pr-{n}-lookups.json。")
        return

    try:
        ledger = json.loads(ledger_path.read_text(encoding="utf-8"))
    except ValueError as exc:
        rep.fail("自动记账账本解析", str(exc))
        return

    l_errs: List[str] = []
    if ledger.get("repo_url") != SPENDARY_REPO:
        l_errs.append(f"repo_url={ledger.get('repo_url')!r}")
    if ledger.get("pr_number") != 2:
        l_errs.append(f"pr_number={ledger.get('pr_number')!r}")
    if ledger.get("base_sha") != pkt.get("base_sha") or ledger.get("head_sha") != pkt.get("head_sha"):
        l_errs.append("base_sha/head_sha 与 packet 不一致")
    lookups = ledger.get("lookups")
    if not isinstance(lookups, list) or len(lookups) < 2:
        l_errs.append(f"lookups 条数不足（需 >=2，实际 {len(lookups) if isinstance(lookups, list) else type(lookups).__name__}）")
    else:
        sheet_with_ranges = [
            e for e in lookups
            if isinstance(e, dict)
            and e.get("path") == "src/Sheet.jsx"
            and e.get("side") in ("head", "base")
            and e.get("commit_sha") in (pkt.get("head_sha"), pkt.get("base_sha"))
            and isinstance(e.get("ranges"), list)
            and e.get("ranges")
        ]
        if not sheet_with_ranges:
            l_errs.append("lookups 中缺少 src/Sheet.jsx 带 side/commit_sha/ranges 的记录")

    if l_errs:
        rep.fail("自动记账账本（pr-2-lookups.json）", "；".join(l_errs))
    else:
        rep.ok("自动记账账本（pr-2-lookups.json）", f"已记账 {len(lookups)} 条，SHA 与 packet 一致")


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Week 3 Step 1 black-box verifier for skills/large-repo-context/ (stdlib only)."
    )
    parser.add_argument(
        "--skill-dir",
        default="skills/large-repo-context",
        help="Path to the skill directory (default: skills/large-repo-context)",
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        help="Run only offline structure/syntax/negative-CLI checks (no GitHub API calls)",
    )
    parser.add_argument(
        "--keep-tmp",
        action="store_true",
        help="Keep temporary test directory for debugging",
    )
    args = parser.parse_args(argv)

    skill_dir = Path(args.skill_dir).resolve()
    rep = Reporter()
    print(f"开始验收 Skill：{skill_dir}")

    scripts_ok = check_group_1_structure(skill_dir, rep)
    scripts_dir = skill_dir / "scripts"

    tmp_dir = Path(tempfile.mkdtemp(prefix="verify-skill-"))
    try:
        if args.offline:
            rep.group("第 2 组｜extract_skeleton.py 实测")
            rep.skip("extract_skeleton.py 实测", "已启用 --offline")
            _check_pr_packet_group3(scripts_dir, tmp_dir, rep, offline=True)
            rep.group("第 4 组｜inspect_repo_file.py 实测")
            rep.skip("inspect_repo_file.py 实测", "已启用 --offline")
        elif not scripts_ok:
            rep.group("第 2–4 组｜联网实测")
            rep.skip("跳过联网实测", "请先修好第 1 组里未通过的脚本")
        else:
            check_group_2_skeleton(scripts_dir, tmp_dir, rep)
            spendary_pkt = _check_pr_packet_group3(scripts_dir, tmp_dir, rep, offline=False)
            check_group_4_inspector(scripts_dir, spendary_pkt, rep)
    finally:
        if args.keep_tmp:
            print(f"\n临时目录已保留：{tmp_dir}")
        else:
            shutil.rmtree(tmp_dir, ignore_errors=True)

    return rep.summary()


if __name__ == "__main__":
    raise SystemExit(main())
