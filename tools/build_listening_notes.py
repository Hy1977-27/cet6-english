#!/usr/bin/env python3
"""为听力题生成「听力原文 + 逐题精讲解析」，写回 data/exams/<exam>.json。

用法：
  SILICONFLOW_API_KEY=... python3 tools/build_listening_notes.py cet6_2024_06_1 [更多 exam id...] [--force]

产出（写回试卷 JSON）：
  - 每个听力 group 增加 transcript（全文，英文）
  - 每个听力 question 增加 explain：
      { evidence_en, evidence_zh, reason, paraphrase[], traps{A..D}, tip }
  - 已存在的内容默认跳过；--force 重新生成
  - 中间缓存放 tools/_cache/（不入库）

依赖环境变量 SILICONFLOW_API_KEY；使用 Qwen/Qwen3-ASR-1.7B 转写 +
deepseek-ai/DeepSeek-V4.1-Flash 生成解析。
"""
import concurrent.futures
import json
import os
import re
import sys
import time

import requests

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXAM_DIR = os.path.join(BASE, "data", "exams")
CACHE_DIR = os.path.join(BASE, "tools", "_cache")
SF_BASE = "https://api.siliconflow.cn/v1"
ASR_MODEL = "Qwen/Qwen3-ASR-1.7B"
LLM_MODEL = "deepseek-ai/DeepSeek-V4.1-Flash"
KEY = os.environ.get("SILICONFLOW_API_KEY", "")

SYS_PROMPT = """你是一位经验丰富的大学英语六级听力老师。你会收到一段听力原文（语音识别转写，可能有少量标点或识别小错）、这一组的题目选项和正确答案。请为每道题写出可以直接展示给学生的中文精讲解析。只输出 JSON 对象。
要求：
1. evidence_en：从听力原文中逐字摘录能直接支撑正确答案的 1-2 句关键证据句，必须与原文完全一致（不要改写、不要添加省略号）。
2. evidence_zh：evidence_en 的自然中文翻译。
3. reason：具体说明正确答案为什么对，指出原文与正确选项之间的同义替换或逻辑关系。
4. paraphrase：列出关键同义替换，格式 "原文表达 → 选项表达"（中文说明，保留英文）。
5. traps：对象，键为三个错误选项字母（如 A/C/D），每个值用一句具体的话说明该干扰项错在哪里（与原文哪个细节矛盾/偷换/未提及），不要空话。
6. tip：一句可操作的听音提示（例如要盯住哪个信号词/转折/数字）。
所有解释用中文，英文引用保留英文；具体到本题，不讲套话。
JSON 格式：{"questions":[{"num":1,"evidence_en":"...","evidence_zh":"...","reason":"...","paraphrase":["..."],"traps":{"A":"...","B":"...","D":"..."},"tip":"..."}]}"""


def norm(t):
    t = str(t or "")
    for a, b in (("’", "'"), ("‘", "'"), ("“", '"'), ("”", '"'), ("—", "-"), ("–", "-")):
        t = t.replace(a, b)
    return re.sub(r"\s+", " ", t).strip().lower()


def asr_group(seg, force=False):
    """返回该段听力音频的转写文本，带文件缓存。"""
    os.makedirs(CACHE_DIR, exist_ok=True)
    cache_path = os.path.join(CACHE_DIR, os.path.basename(seg["file"]) + ".txt")
    if os.path.exists(cache_path) and not force and os.path.getsize(cache_path) > 200:
        return open(cache_path, encoding="utf-8").read()
    path = os.path.join(BASE, seg["file"])
    last = ""
    for attempt in range(4):
        try:
            with open(path, "rb") as f:
                r = requests.post(
                    SF_BASE + "/audio/transcriptions",
                    headers={"Authorization": "Bearer " + KEY},
                    files={"file": (os.path.basename(path), f, "audio/mpeg")},
                    data={"model": ASR_MODEL},
                    timeout=240,
                )
            if r.status_code == 200:
                text = str(r.json().get("text", "")).strip()
                if len(text) > 200:
                    with open(cache_path, "w", encoding="utf-8") as fh:
                        fh.write(text)
                    return text
                last = "short text"
            else:
                last = f"HTTP {r.status_code} {r.text[:160]}"
        except Exception as e:  # noqa: BLE001
            last = repr(e)
        time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"ASR 失败 {seg['file']}: {last}")


def chat(sys_prompt, user_msg, max_tokens=3000):
    body = {
        "model": LLM_MODEL,
        "temperature": 0.2,
        "max_tokens": max_tokens,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user_msg},
        ],
    }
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


def explain_group(exam, group, transcript, force=False):
    """为一组听力题生成逐题 explain，返回 {qnum: explain}。"""
    qnums = [q["num"] for q in group["questions"]]
    if not force and all(q.get("explain") for q in group["questions"]):
        return {q["num"]: q["explain"] for q in group["questions"]}
    ans = exam["answers"]["listening"]
    qinfo = [
        {"num": q["num"], "answer": ans[q["num"] - 1], "options": dict(zip("ABCD", q["opts"]))}
        for q in group["questions"]
    ]
    nt = norm(transcript)
    feedback = ""
    data = None
    for _ in range(3):
        user = json.dumps({"transcript": transcript, "questions": qinfo}, ensure_ascii=False) + feedback
        txt = chat(SYS_PROMPT, user)
        try:
            data = json.loads(txt)
        except Exception:  # noqa: BLE001
            feedback = "\n注意：上次输出不是合法 JSON，请重新只输出 JSON 对象。"
            continue
        qs = {int(x.get("num")): x for x in data.get("questions", []) if x.get("num") is not None}
        bad = []
        for n in qnums:
            x = qs.get(n)
            if not x or not (x.get("evidence_en") and x.get("evidence_zh") and x.get("reason") and x.get("tip") and isinstance(x.get("traps"), dict)):
                bad.append(n)
            elif norm(x["evidence_en"]) not in nt:
                bad.append(n)
        if not bad:
            return {n: clean_explain(qs[n], ans[n - 1] if n - 1 < len(ans) else "") for n in qnums}
        missing = [n for n in qnums if n in bad]
        feedback = (
            "\n注意：上次输出有问题，以下题号需要修正："
            + "、".join(str(x) for x in missing)
            + "。evidence_en 必须逐字摘自原文（不能改写），且属于原文证据句。请重新输出完整 JSON。"
        )
    if data:
        qs = {int(x.get("num")): x for x in data.get("questions", []) if x.get("num") is not None}
        if all(n in qs for n in qnums):
            return {n: clean_explain(qs[n], ans[n - 1] if n - 1 < len(ans) else "") for n in qnums}
    raise RuntimeError("解析生成失败 group qlo=%s" % group.get("qlo"))


def clean_explain(x, answer):
    traps = {k: str(v).strip() for k, v in (x.get("traps") or {}).items() if str(v).strip()}
    para = x.get("paraphrase") or []
    if isinstance(para, str):
        para = [para]
    return {
        "evidence_en": str(x.get("evidence_en", "")).strip(),
        "evidence_zh": str(x.get("evidence_zh", "")).strip(),
        "reason": str(x.get("reason", "")).strip(),
        "paraphrase": [str(p).strip() for p in para if str(p).strip()],
        "traps": traps,
        "tip": str(x.get("tip", "")).strip(),
    }


def process_exam(exam_id, force=False):
    path = os.path.join(EXAM_DIR, exam_id + ".json")
    exam = json.load(open(path, encoding="utf-8"))
    segs = {s["qlo"]: s for s in (exam.get("audio") or {}).get("groups") or []}
    groups = [g for sec in (exam.get("listening") or []) for g in (sec.get("groups") or [])]
    if not groups or not segs:
        print(f"[{exam_id}] 无分段听力音频，跳过")
        return

    def work(g):
        seg = segs.get(g["qlo"])
        if not seg:
            return g["qlo"], None, None
        text = asr_group(seg, force=force)
        ex = explain_group(exam, g, text, force=force)
        return g["qlo"], text, ex

    results = {}
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        for qlo, text, ex in pool.map(work, groups):
            results[qlo] = (text, ex)
            print(f"[{exam_id}] group qlo={qlo} done", flush=True)

    changed = False
    for g in groups:
        text, ex = results.get(g["qlo"], (None, None))
        if text is None or ex is None:
            continue
        if text and g.get("transcript") != text:
            g["transcript"] = text
            changed = True
        for q in g["questions"]:
            if q["num"] in ex and q.get("explain") != ex[q["num"]]:
                q["explain"] = ex[q["num"]]
                changed = True
    if changed:
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(exam, fh, ensure_ascii=False, separators=(",", ":"))
            fh.write("\n")
        print(f"[{exam_id}] 已写回 {path}")
    else:
        print(f"[{exam_id}] 无变化")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv
    if not args or not KEY:
        print("用法: SILICONFLOW_API_KEY=... python3 tools/build_listening_notes.py <exam_id> [...] [--force]")
        sys.exit(1)
    for eid in args:
        process_exam(eid, force=force)


if __name__ == "__main__":
    main()
