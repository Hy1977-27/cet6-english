#!/usr/bin/env python3
"""按「真题出镜频次 + 通用英语词频」重排六级核心词表（data/words.json）。

用法：python3 tools/rank_words.py [--dry-run]
依赖：pip install --user wordfreq

计分：
  examFreq = 该词（含常见屈折变形）在本工具 12 套真题 + 7 套听力原文 + 范文/译文中的出现次数
  zipf     = wordfreq 通用英语词频（0-8，越大越常用）
  score    = zipf + 0.9 * ln(1 + examFreq)
排序：score 降序；同时把 examFreq / zipf / score / rank 写回词表，并按新顺序排列数组。
"""
import collections
import glob
import json
import math
import os
import re
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORDS_PATH = os.path.join(BASE, "data", "words.json")

try:
    from wordfreq import zipf_frequency
except ImportError:
    print("缺少 wordfreq：先执行 python3 -m pip install --user wordfreq")
    sys.exit(1)


def add_text(x, parts):
    if isinstance(x, str):
        parts.append(x)
    elif isinstance(x, list):
        for y in x:
            add_text(y, parts)
    elif isinstance(x, dict):
        for k, v in x.items():
            if k in ("sampleZh", "zh", "tips"):
                continue
            add_text(v, parts)


def build_corpus():
    parts = []
    for f in sorted(glob.glob(os.path.join(BASE, "data", "exams", "*.json"))):
        d = json.load(open(f, encoding="utf-8"))
        for k in ("writing", "listening", "cloze", "matching", "sectionC"):
            add_text(d.get(k), parts)
    mp = os.path.join(BASE, "data", "materials.json")
    if os.path.exists(mp):
        for _eid, row in json.load(open(mp, encoding="utf-8")).items():
            add_text((row.get("writing") or {}).get("sample", ""), parts)
            add_text((row.get("translation") or {}).get("sample", ""), parts)
    text = " ".join(parts)
    return re.findall(r"[A-Za-z]+(?:[-'][A-Za-z]+)*", text.lower())


VOWELS = "aeiou"


def word_forms(w):
    """生成常见屈折形式（复数/过去式/进行时/比较级等），用于粗略统计真题出镜。"""
    fs = {w}
    if w.endswith("y") and len(w) > 1 and w[-2] not in VOWELS:
        fs |= {w[:-1] + "ies", w[:-1] + "ied", w[:-1] + "ier", w[:-1] + "iest"}
    fs |= {w + "s", w + "es", w + "ed", w + "ing", w + "er", w + "est"}
    if w.endswith("e"):
        fs |= {w + "d", w[:-1] + "ing", w + "r", w + "st"}
    if len(w) >= 3 and w[-1] not in VOWELS and w[-2] in VOWELS and w[-1] not in "wxy":
        fs |= {w + w[-1] + "ed", w + w[-1] + "ing"}
    return fs


def main():
    dry_run = "--dry-run" in sys.argv
    words = json.load(open(WORDS_PATH, encoding="utf-8"))
    tokens = build_corpus()
    cnt = collections.Counter(tokens)
    print(f"真题语料：{len(tokens)} 词次，{len(cnt)} 个不同词形")

    rows = []
    for it in words:
        w = str(it["w"]).strip()
        lw = w.lower()
        ef = sum(cnt.get(f, 0) for f in word_forms(lw))
        z = float(zipf_frequency(lw, "en"))
        score = z + 0.9 * math.log1p(ef)
        row = dict(it)
        row["examFreq"] = ef
        row["zipf"] = round(z, 2)
        row["score"] = round(score, 2)
        rows.append(row)

    rows.sort(key=lambda r: (-r["score"], -r["examFreq"], -r["zipf"], r["w"].lower()))
    for i, r in enumerate(rows, 1):
        r["rank"] = i

    zero = sum(1 for r in rows if r["examFreq"] == 0)
    high = sum(1 for r in rows if r["examFreq"] >= 10)
    print(f"词表：{len(rows)} 词；真题出现过 {len(rows) - zero} 词，未出现 {zero} 词，出镜≥10 次 {high} 词")
    print("\n=== 前 50 词 ===")
    for r in rows[:50]:
        print(f"{r['rank']:>4} {r['w']:<16} exam={r['examFreq']:>3} zipf={r['zipf']:.2f} score={r['score']:.2f}")
    print("\n=== 后 50 词 ===")
    for r in rows[-50:]:
        print(f"{r['rank']:>4} {r['w']:<16} exam={r['examFreq']:>3} zipf={r['zipf']:.2f} score={r['score']:.2f}")

    if dry_run:
        print("\n[dry-run] 未写回 words.json")
        return
    with open(WORDS_PATH, "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))
    print(f"\n已写回 {WORDS_PATH}（按新顺序排列，并加 examFreq / zipf / score / rank 字段）")


if __name__ == "__main__":
    main()
