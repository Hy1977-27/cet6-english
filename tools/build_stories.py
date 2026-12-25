#!/usr/bin/env python3
"""把重排后的六级核心词按每日配额分组成故事，预生成英文故事 + 中文译文 + 逐句音频。

用法：
  SILICONFLOW_API_KEY=... python3 tools/build_stories.py --ids s001 s002 s003
  SILICONFLOW_API_KEY=... python3 tools/build_stories.py --all
  python3 tools/build_stories.py --ids s001 --force        # 重新生成故事文本
  python3 tools/build_stories.py --ids s001 --audio-only   # 只补/重生成音频

分组（与 planner 的 24→12→0 词量一致，见 build_groups）：
  s001–s005：25 词（24 + 前 5 篇各并入 1 词）  → 125
  s006–s067：24 词（62 篇）                    → 1488
  s068–s128：12 词（61 篇）                    → 732
  合计 128 篇、2345 词

产出：
  - data/stories.json（数据库：标题、目标词、段落、中文译文、逐句文本、音频路径）
  - audio/stories/<storyId>_<nn>.mp3（逐句音频，供听写/跟读/整篇播放）
依赖：pip install --user edge-tts（以及环境变量 SILICONFLOW_API_KEY）
"""
import argparse
import json
import os
import re
import sys
import subprocess
import time

import requests

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORDS_PATH = os.path.join(BASE, "data", "words.json")
STORIES_PATH = os.path.join(BASE, "data", "stories.json")
AUDIO_DIR = os.path.join(BASE, "audio", "stories")
CACHE_DIR = os.path.join(BASE, "tools", "_cache")
SF_BASE = "https://api.siliconflow.cn/v1"
LLM_MODEL = "deepseek-ai/DeepSeek-V4.1-Flash"
TTS_MODEL = "FunAudioLLM/CosyVoice2-0.5B"
TTS_VOICE = "FunAudioLLM/CosyVoice2-0.5B:anna"
TTS_BITRATE = "32"
KEY = os.environ.get("SILICONFLOW_API_KEY", "")

SYS_PROMPT = """你是一位资深的大学英语六级辅导老师，擅长把单词编进自然、好记的小故事里。你会收到一组目标单词（附词性和中文释义）和篇幅要求。请编写一篇英文小故事，让学生通过语境记住这些单词，并输出 JSON。
硬性要求：
1. 每个目标单词必须在故事中**原样出现且恰好出现一次**：拼写与给定形式完全一致（句首可大写），**绝对不能改变形式**——不得加 s/es/ed/ing，例如目标词 factor 必须写成 factor（不能写 factors/factors），environment 必须写成 environment（不能写 environments）。
2. 每个目标词的使用必须符合给出的词性与主要释义，上下文要给出足够线索让读者能猜出它的意思。
3. 故事要有连贯的情节（起因—发展—结尾），可以分 2-4 段；不要写成单词罗列或生硬堆砌。
4. 语言难度：六级可读，中等句长（平均每句 12-20 词，避免超长难句），多用自然连接词，适合朗读和听写。
5. 英文正文严格控制在要求词数范围内（±10%）。
6. 附中文标题与逐段中文翻译（与英文段落一一对应，忠实通顺，不逐字硬译）。
7. 只输出 JSON 对象，格式：
{"title":"英文标题","titleZh":"中文标题","paragraphs":["第一段英文","第二段英文"],"zh":["第一段中文","第二段中文"]}"""


def build_groups():
    """按排好序的 words.json 生成 128 个故事分组。"""
    words = json.load(open(WORDS_PATH, encoding="utf-8"))
    assert len(words) == 2345, "words.json 应为 2345 个词（已重排）"
    assert "rank" in words[0], "请先运行 tools/rank_words.py 重排 words.json"
    groups = []
    idx = 0

    def take(n):
        nonlocal idx
        chunk = words[idx:idx + n]
        idx += n
        return chunk

    for i in range(5):
        groups.append({"id": "s%03d" % (len(groups) + 1), "stage": "24", "words": take(25)})
    for i in range(62):
        groups.append({"id": "s%03d" % (len(groups) + 1), "stage": "24", "words": take(24)})
    for i in range(61):
        groups.append({"id": "s%03d" % (len(groups) + 1), "stage": "12", "words": take(12)})
    assert idx == 2345, idx
    assert len(groups) == 128, len(groups)
    return groups


def target_range(n_words):
    if n_words >= 20:
        return 230, 310
    return 120, 175


def norm_tokens(text):
    return [t.lower() for t in re.findall(r"[A-Za-z]+(?:[-'][A-Za-z]+)*", text)]


def split_sentences(paragraphs):
    out = []
    for p in paragraphs:
        p = re.sub(r"\s+", " ", str(p)).strip()
        if not p:
            continue
        # 按句末标点切句；句首的引号留给下一句，避免把引语切碎
        parts = re.split(r"(?<=[.!?])\s+(?=[\"“'‘]?[A-Z0-9])", p)
        for s in parts:
            s = s.strip()
            if s:
                out.append(s)
    return out


def chat(sys_prompt, user_msg, max_tokens=2200):
    body = {
        "model": LLM_MODEL,
        "temperature": 0.6,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user_msg},
        ],
    }
    err = ""
    for attempt in range(4):
        try:
            r = requests.post(
                SF_BASE + "/chat/completions",
                headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"},
                json=body,
                timeout=240,
            )
            if r.status_code == 200:
                return r.json()["choices"][0]["message"]["content"]
            err = f"HTTP {r.status_code} {r.text[:200]}"
        except Exception as e:  # noqa: BLE001
            err = repr(e)
        time.sleep(2 * (attempt + 1))
    raise RuntimeError("LLM 失败: " + err)


def validate_story(data, group):
    words = [w["w"].lower() for w in group["words"]]
    problems = []
    if not isinstance(data, dict):
        return ["输出不是 JSON 对象"]
    for k in ("title", "titleZh"):
        if not str(data.get(k, "")).strip():
            problems.append(f"缺少 {k}")
    paras = data.get("paragraphs")
    zh = data.get("zh")
    if not isinstance(paras, list) or not (2 <= len(paras) <= 4):
        problems.append("paragraphs 需为 2-4 段")
        return problems
    if not isinstance(zh, list) or len(zh) != len(paras):
        problems.append("zh 段数必须与 paragraphs 一致")
    texts = [str(p).strip() for p in paras]
    if any(not p for p in texts):
        problems.append("存在空段落")
    full = " ".join(texts)
    toks = norm_tokens(full)
    lo, hi = target_range(len(words))
    if not (lo * 0.9 <= len(toks) <= hi * 1.1):
        problems.append(f"词数 {len(toks)} 不在 {lo}-{hi} 附近")
    from collections import Counter

    cnt = Counter(toks)
    for w in words:
        c = cnt.get(w, 0)
        if c != 1:
            problems.append(f"目标词 {w} 必须原样出现恰好 1 次，实际 {c} 次（不得写成复数/过去式等变形）")
    zh_text = "".join(str(x) for x in (zh or []))
    if len(re.findall(r"[\u4e00-\u9fff]", zh_text)) < len(words) * 4:
        problems.append("中文译文过短")
    sents = split_sentences(texts)
    if len(sents) < len(words) // 2 + 2:
        problems.append(f"句子数偏少（{len(sents)}）")
    if any(len(norm_tokens(s)) > 42 for s in sents):
        problems.append("存在超过 42 词的过长句")
    return problems


def generate_story(group, force=False):
    sid = group["id"]
    os.makedirs(CACHE_DIR, exist_ok=True)
    cache_path = os.path.join(CACHE_DIR, "story_" + sid + ".json")
    if os.path.exists(cache_path) and not force:
        try:
            data = json.load(open(cache_path, encoding="utf-8"))
            if not validate_story(data, group):
                return data
        except Exception:  # noqa: BLE001
            pass
    n = len(group["words"])
    lo, hi = target_range(n)
    word_lines = "\n".join(f"- {w['w']} ({w.get('t', '')})" for w in group["words"])
    user = (
        f"请写一篇英文小故事，把这 {n} 个目标词各用一次（原样拼写、恰好一次），"
        f"篇幅 {lo}-{hi} 词，分 2-4 段，并附逐段中文翻译。\n目标词（含词性、释义）：\n{word_lines}"
    )
    feedback = ""
    for _ in range(4):
        txt = chat(SYS_PROMPT, user + feedback)
        try:
            data = json.loads(txt)
        except Exception:  # noqa: BLE001
            feedback = "\n上次输出不是合法 JSON，请只输出 JSON 对象。"
            continue
        probs = validate_story(data, group)
        if not probs:
            # 去掉多余空白，统一段落
            data["paragraphs"] = [re.sub(r"\s+", " ", str(p)).strip() for p in data["paragraphs"]]
            data["zh"] = [str(z).strip() for z in data["zh"]]
            data = {k: data[k] for k in ("title", "titleZh", "paragraphs", "zh")}
            with open(cache_path, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=1)
            return data
        feedback = "\n上次故事不合格，问题：" + "；".join(probs[:8]) + "。注意 paragraphs 必须是 JSON 数组（2-3 个字符串，每段一个元素），zh 也是等长数组；请修正后重新输出完整 JSON。"
    raise RuntimeError(f"故事生成失败 {sid}: {probs[:5]}")


def tts_sentence(text, path):
    """用硅基流动 CosyVoice TTS 生成单句 mp3，再用 lame 压到 32kbps 单声道（约 4KB 秒）。"""
    if os.path.exists(path) and os.path.getsize(path) > 1500:
        return True
    body = {"model": TTS_MODEL, "voice": TTS_VOICE, "input": text, "response_format": "mp3"}
    raw = path + ".raw.mp3"
    for attempt in range(4):
        try:
            r = requests.post(
                SF_BASE + "/audio/speech",
                headers={"Authorization": "Bearer " + KEY, "Content-Type": "application/json"},
                json=body,
                timeout=120,
            )
            if r.status_code == 200 and len(r.content) > 1000:
                with open(raw, "wb") as f:
                    f.write(r.content)
                subprocess.run(
                    ["lame", "-b", TTS_BITRATE, "-m", "m", "--silent", raw, path],
                    check=True, timeout=60,
                )
                try:
                    os.remove(raw)
                except OSError:
                    pass
                if os.path.exists(path) and os.path.getsize(path) > 800:
                    return True
            else:
                time.sleep(1.5 * (attempt + 1))
        except Exception:  # noqa: BLE001
            time.sleep(1.5 * (attempt + 1))
    return False


def make_story_record(group, data):
    sents = split_sentences(data["paragraphs"])
    sid = group["id"]
    sentence_objs = []
    for i, s in enumerate(sents, 1):
        sentence_objs.append({"en": s, "audio": f"audio/stories/{sid}_{i:02d}.mp3"})
    return {
        "id": sid,
        "stage": group["stage"],
        "title": data["title"],
        "titleZh": data["titleZh"],
        "words": [w["w"] for w in group["words"]],
        "paragraphs": data["paragraphs"],
        "zh": data["zh"],
        "sentences": sentence_objs,
    }


def make_audio(record, force=False):
    from concurrent.futures import ThreadPoolExecutor

    os.makedirs(AUDIO_DIR, exist_ok=True)
    sid = record["id"]
    if force:
        for fn in os.listdir(AUDIO_DIR):
            if fn.startswith(sid + "_") and fn.endswith(".mp3"):
                os.remove(os.path.join(AUDIO_DIR, fn))
    paths = [os.path.join(BASE, s["audio"]) for s in record["sentences"]]
    with ThreadPoolExecutor(3) as pool:
        results = list(pool.map(lambda p: tts_sentence(p[1], p[0]), zip(paths, [s["en"] for s in record["sentences"]])))
    bad = [i + 1 for i, ok in enumerate(results) if not ok]
    if bad:
        raise RuntimeError(f"{sid} 音频生成失败句：{bad}")
    # 多余的旧句子音频清理掉
    n = len(record["sentences"])
    for fn in os.listdir(AUDIO_DIR):
        m = re.match(re.escape(sid) + r"_(\d+)\.mp3$", fn)
        if m and int(m.group(1)) > n:
            os.remove(os.path.join(AUDIO_DIR, fn))
    return len(results)


def load_stories():
    if os.path.exists(STORIES_PATH):
        try:
            return json.load(open(STORIES_PATH, encoding="utf-8"))
        except Exception:  # noqa: BLE001
            pass
    return {"version": 1, "stories": []}


def save_stories(db):
    db["stories"].sort(key=lambda s: s["id"])
    with open(STORIES_PATH, "w", encoding="utf-8") as f:
        json.dump(db, f, ensure_ascii=False, separators=(",", ":"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ids", nargs="*", default=[])
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--audio-only", action="store_true")
    ap.add_argument("--no-audio", action="store_true")
    ap.add_argument("--workers", type=int, default=3)
    args = ap.parse_args()
    groups = build_groups()
    by_id = {g["id"]: g for g in groups}
    todo = [by_id[i] for i in args.ids] if args.ids else (groups if args.all else [])
    if not todo:
        print("请指定 --ids s001 ... 或 --all")
        return
    db = load_stories()
    existing = {s["id"]: s for s in db["stories"]}

    if args.audio_only:
        for g in todo:
            sid = g["id"]
            rec = existing.get(sid)
            if not rec:
                print(f"[{sid}] 还没有故事记录，跳过")
                continue
            n = make_audio(rec, force=True)
            print(f"[{sid}] 音频 {n} 句完成", flush=True)
        return

    from concurrent.futures import ThreadPoolExecutor, as_completed

    def work(g):
        sid = g["id"]
        data = generate_story(g, force=args.force)
        rec = make_story_record(g, data)
        if not args.no_audio:
            rec["audioCount"] = make_audio(rec, force=args.force)
        return sid, rec

    failures = []
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futs = {pool.submit(work, g): g["id"] for g in todo}
        for fut in as_completed(futs):
            sid = futs[fut]
            try:
                _, rec = fut.result()
            except Exception as e:  # noqa: BLE001
                failures.append(sid)
                print(f"[{sid}] FAIL: {e}", flush=True)
                continue
            existing[sid] = rec
            db["stories"] = list(existing.values())
            save_stories(db)
            print(f"[{sid}] 完成：{rec['title']} | {len(rec['words'])} 词 | {len(rec['sentences'])} 句 | 音 {'skipped' if args.no_audio else 'ok'}", flush=True)
    db["stories"] = list(existing.values())
    save_stories(db)
    print("stories.json 现有", len(db["stories"]), "篇", "| 本次失败", len(failures), failures[:20])
    if failures:
        sys.exit(1)


if __name__ == "__main__":
    main()
