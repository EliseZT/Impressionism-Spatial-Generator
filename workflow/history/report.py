import json
from collections import Counter
from pathlib import Path

out = Path("outputs/inhabiting-perception-phase-01")
m = json.loads((out / "prototype_manifest.json").read_text(encoding="utf-8"))
lines = [r"""# Inhabiting Perception · 第一阶段

本目录保存对 `D:\桌面\skills\workflow demo` 的只读盘点与待审核候选。JSON 中的媒体路径以该目录为基准。原始媒体留在原位置。

| 数据集 | 文件与记录核对 | 候选 |
| --- | --- | --- |
| 印象派图像 | 300 张 JPEG，与图像索引及审查表逐条对应 | 16 张开发，4 张留出验证 |
| 抽象构成 | 300 张 JPEG，与图像索引及审查表逐条对应 | 25 张，覆盖 5 类构图结构 |
| 自然音频 | 136 条记录均有源录音和 MP3 预览，其中 100 条在用、36 条已排除 | 40 条，10 类各 4 条 |

[完整数据清单](dataset_inventory.json)记录文件相对路径、字节数、原有元数据和缺口统计。[候选清单](prototype_manifest.json)记录样本 ID、分组、路径和选择依据。

## 元数据缺口

- **印象派**：300 条笔触字段为空。5 条缺数值年份，均保留原有展示日期。授权说明和来源链接齐全，3 条已有本地授权核验标记，297 条人工授权状态为空。
- **抽象构成**：作者、标题、年份、类别、关键词、来源链接与授权说明齐全。300 条人工授权状态为空，核验标记均为 false。包含 4 条标为俄罗斯构成主义的作品，其中 3 条入选。
- **音频**：100 条在用记录都有作者、来源、授权、原始时长、采样率、声道和登记的哈希值。审查表没有独立的录音日期、地点、设备或人工试听结论字段。5 条有接近满幅的告警，候选避开这 5 条。现场核对了文件存在性与大小，哈希值沿用原表。本阶段依据现有筛查记录，候选听感与人声情况仍待人工试听。现有音频特征表为空，分析清单及站点声音索引为空数组。
- **口径**：数据集名称沿用目录。候选按画面结构选择，清单中的流派、来源和授权均沿用本地记录，本阶段未逐条复核外部资料。

## 印象派候选

[16 张开发图](development-contact.jpg) · [4 张留出图](held_out-contact.jpg)

开发组覆盖六类结构。留出组采用稀疏与拥挤点场、低对比横向结构及倒影边界，留待初版规则固定后验证。分类来自缩略图人工观察，可改动。

| ID | 作品与作者 | 分组 | 主特征 | 入选理由 |
| --- | --- | --- | --- | --- |"""]
for row in m["impressionist"]:
    split = "开发" if row["split"] == "development" else "留出"
    lines.append(f'| {row["id"]} | {row["title"]} · {row["artist"]} | {split} | {row["visual_feature"]} | {row["selection_reason"]} |')
lines.append("""
## 抽象构成候选

[25 张抽象构成图](abstract-contact.jpg)

五类各 5 张，覆盖轴线与交叉、曲线与环形、块面与负空间、重复与疏密、软边与有机形态。依构图选样，兼顾规则网格、独立块体、稀疏点场与模糊渐变。

## 自然音频候选

每类从在用且质量告警栏为空的记录中，按原始录音时长排序取首尾和约三分之一、三分之二位置。同长以 ID 排序。预览位置和原始录音位置均在候选清单中。

| 类别 | ID | 原始录音时长（秒） |
| --- | --- | --- |""")
for category in dict.fromkeys(row["category_zh"] for row in m["audio"]):
    group = [row for row in m["audio"] if row["category_zh"] == category]
    ids = "、".join(row["id"] for row in group)
    durations = "、".join(f'{float(row["source_duration_sec"]):.1f}' for row in group)
    lines.append(f"| {category} | {ids} | {durations} |")
(out / "README.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
(out / "EXPERIMENT_LOG.md").write_text("""# 实验日志

## Phase 01 · 数据盘点与候选选择

- 状态：已完成盘点，候选待审核。
- 输入：workflow demo 下两组图像和一组自然音频。
- 方法：图像索引与 JPEG 按 ID 核对，浏览缩略图按构图选样；音频以筛查后的审查表核对源文件与预览，按类别分层、按原始时长位置选样。
- 结果：盘点 600 张图像和 136 条录音记录；提出 20 张印象派、25 张抽象构成和 40 条音频，附三个接触表。
- 观察：印象派笔触字段全部为空，图像授权人工核验覆盖有限，音频缺人工试听结论。详情见 README。
- 审核记录：待用户反馈。首版候选记录于 prototype_manifest.json。
""", encoding="utf-8")
assert Counter(row["split"] for row in m["impressionist"]) == {"development": 16, "held_out": 4}
assert set(Counter(row["category"] for row in m["audio"]).values()) == {4}
assert set(Counter(row["visual_feature"] for row in m["abstract"]).values()) == {5}
