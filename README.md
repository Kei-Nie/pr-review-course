# pr-review-course · 课程验收工具（`course-tools` 分支）

这个分支专门存放课程配套的只读验收脚本，和 `main` 分支（31 个 Spendary 样本 PR）相互独立。

## 第 3 周第 1 步 · Skill 黑盒验收脚本（`w3/verify_skill.py`）

无第三方依赖（仅 Python 3 标准库），自动检查：
1. `SKILL.md` 头部名片、4 个核心模块与 3 个脚本引用，以及脚本语法 / 安全 / `--help`
2. `extract_skeleton.py` 在 `Kei-Nie/spendary4` 上的全量与增量扫描
3. `fetch_pr_packet.py` 链接拦截护栏 + `spendary4 #2` + `flask #6096`（`>16KB` 大文件切片与 CI 工作流识别）
4. `inspect_repo_file.py` 越界路径拒绝、现查原文与 `pr-2-lookups.json` 自动记账

在你的项目工作区根目录运行：

**Mac / Linux**
```bash
curl -fsSL https://raw.githubusercontent.com/Kei-Nie/pr-review-course/course-tools/w3/verify_skill.py -o verify_skill.py
python3 verify_skill.py
```

**Windows (PowerShell)**
```powershell
irm https://raw.githubusercontent.com/Kei-Nie/pr-review-course/course-tools/w3/verify_skill.py -OutFile verify_skill.py
python verify_skill.py
```

- 默认检查 `skills/large-repo-context/`，可用 `--skill-dir <路径>` 指定目录。
- 仅跑离线检查可加 `--offline`。
- 建议先运行 `gh auth status` 确认已登录 GitHub，避免匿名 API 限流。

## 第 4 周第 1 节 · Eval 题库（`w4/`）

- `w4/dataset.json`：31 道题（训练集 11、回归测试集 12、测试集 8），每题有 PR 链接、固定版本号和标准答案。**含测试集答案，改完 Agent 之前不要看。**
- `w4/import_datasets.py`：把题库导入本地 MLflow，登记成 3 份数据集。不调用模型。

把两个文件放进工作区的 `eval/` 文件夹，在工作区根目录运行：

```bash
uv run --python 3.12 --with mlflow==3.18.0 eval/import_datasets.py
```
