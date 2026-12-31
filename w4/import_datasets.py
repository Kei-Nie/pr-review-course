"""把 dataset.json 里的 31 道题导入 MLflow，登记成 3 份数据集。

不调用模型，不花钱。重复运行也不会多出数据。

用法（在工作区根目录运行，dataset.json 和本文件都放在 eval/ 里）：
  uv run --python 3.12 --with mlflow==3.18.0 eval/import_datasets.py
"""

import json
from pathlib import Path

import mlflow
from mlflow.genai import datasets

EVAL_DIR = Path(__file__).resolve().parent
EXPERIMENT = "spendary-pr-review"
SPLITS = ("train", "regression", "test")  # 训练集、回归测试集、测试集


def main() -> None:
    samples = json.loads((EVAL_DIR / "dataset.json").read_text(encoding="utf-8"))["samples"]
    mlflow.set_tracking_uri(f"sqlite:///{(EVAL_DIR / 'mlflow.db').as_posix()}")
    experiment_id = mlflow.set_experiment(EXPERIMENT).experiment_id

    for split in SPLITS:
        name = f"spendary-pr-{split}"
        rows = [
            {
                # inputs：Agent 能看到的题目
                "inputs": {"sample_id": s["id"], "pr_url": s["url"], "head_sha": s["head_sha"]},
                # expectations：只给评分器用的标准答案
                "expectations": s,
            }
            for s in samples
            if s["split"] == split
        ]
        found = datasets.search_datasets(experiment_ids=[experiment_id], filter_string=f"name = '{name}'")
        dataset = found[0] if found else datasets.create_dataset(name=name, experiment_id=[experiment_id])
        dataset.merge_records(rows)  # 同一道题再导入一次只会更新，不会重复
        print(f"{name}: {len(dataset.to_df())} 条")

    print("导入完成")


if __name__ == "__main__":
    main()
