#!/usr/bin/env python3
"""校验 data/stories.json + audio/stories/ 是否完整、覆盖全部 2345 词。"""
import importlib.util
import json
import os
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("bs", os.path.join(BASE, "tools", "build_stories.py"))
bs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bs)

db = json.load(open(bs.STORIES_PATH, encoding="utf-8"))
stories = {s["id"]: s for s in db.get("stories", [])}
groups = bs.build_groups()
errors = []
seen_words = []

for g in groups:
    sid = g["id"]
    exp_words = [w["w"] for w in g["words"]]
    rec = stories.get(sid)
    if not rec:
        errors.append(f"{sid}: 缺故事")
        continue
    if rec.get("words") != exp_words:
        errors.append(f"{sid}: 目标词与分组不一致")
    probs = bs.validate_story({"title": rec.get("title"), "titleZh": rec.get("titleZh"),
                               "paragraphs": rec.get("paragraphs"), "zh": rec.get("zh")}, g)
    if probs:
        errors.append(f"{sid}: " + "；".join(probs[:4]))
    seen_words.extend(rec.get("words", []))
    sents = rec.get("sentences") or []
    if not sents:
        errors.append(f"{sid}: 无句子")
    for i, s in enumerate(sents, 1):
        p = os.path.join(BASE, s.get("audio", ""))
        if not os.path.exists(p) or os.path.getsize(p) < 800:
            errors.append(f"{sid}: 音频缺失/过小 {s.get('audio')}")
    # 多余句子音频
    n = len(sents)
    adir = os.path.join(BASE, "audio", "stories")
    if os.path.isdir(adir):
        for fn in os.listdir(adir):
            if fn.startswith(sid + "_") and fn.endswith(".mp3") and fn != f"{sid}_":
                try:
                    idx = int(fn[len(sid) + 1:-4])
                    if idx > n:
                        errors.append(f"{sid}: 多余音频 {fn}")
                except ValueError:
                    errors.append(f"{sid}: 异常音频文件名 {fn}")

words = json.load(open(bs.WORDS_PATH, encoding="utf-8"))
allw = [w["w"] for w in words]
if seen_words != allw:
    errors.append(f"故事词序/覆盖与 words.json 不一致：故事 {len(seen_words)} 词，词表 {len(allw)} 词")
if len(set(seen_words)) != 2345:
    errors.append(f"去重后词数 {len(set(seen_words))} != 2345")

audio_files = []
for root, _dirs, files in os.walk(os.path.join(BASE, "audio", "stories")):
    audio_files += [os.path.join(root, f) for f in files if f.endswith(".mp3")]
size_mb = sum(os.path.getsize(f) for f in audio_files) / 1e6
print(f"故事 {len(stories)} / {len(groups)} 篇；覆盖目标词 {len(seen_words)}（去重 {len(set(seen_words))}）；音频 {len(audio_files)} 个 {size_mb:.1f}MB")
print("平均每篇句子数", round(sum(len(s.get('sentences') or []) for s in stories.values()) / max(1, len(stories)), 1))
if errors:
    print("发现", len(errors), "个问题：")
    for e in errors[:30]:
        print(" -", e)
    sys.exit(1)
print("全部校验通过 ✓")
