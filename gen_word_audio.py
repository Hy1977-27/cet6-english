#!/usr/bin/env python3
"""为词表（words.json + words_cet4.json）生成单词发音 mp3。
输出到 audio/words/<小写单词>.mp3。已存在且大于 2KB 的跳过。
单词均只含 a-z 和连字符，可直接作文件名。"""
import asyncio, json, os, sys
import edge_tts

BASE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(BASE, "audio", "words")
VOICE = "en-US-AvaNeural"
CONC = 8


def all_words():
    words = set()
    for name in ("words.json", "words_cet4.json"):
        path = os.path.join(BASE, "data", name)
        with open(path, encoding="utf-8") as f:
            for it in json.load(f):
                w = str(it.get("w", "")).strip().lower()
                if w and all(c.isalpha() and c.isascii() or c == "-" for c in w):
                    words.add(w)
    return sorted(words)


async def synth(word, sem, results):
    path = os.path.join(OUT, word + ".mp3")
    if os.path.exists(path) and os.path.getsize(path) > 2000:
        results[word] = "skip"
        return
    async with sem:
        err = ""
        for attempt in range(4):
            try:
                c = edge_tts.Communicate(word, VOICE)
                await c.save(path)
                if os.path.getsize(path) > 2000:
                    results[word] = "ok"
                    return
            except Exception as e:  # noqa: BLE001
                err = repr(e)
                try:
                    os.remove(path)
                except OSError:
                    pass
                await asyncio.sleep(1.5 * (attempt + 1))
        results[word] = "FAIL " + err


async def main():
    os.makedirs(OUT, exist_ok=True)
    words = all_words()
    sem = asyncio.Semaphore(CONC)
    results = {}
    await asyncio.gather(*[synth(w, sem, results) for w in words])
    bad = {k: v for k, v in results.items() if not (v == "ok" or v == "skip")}
    print("total", len(words), "ok", sum(1 for v in results.values() if v == "ok"),
          "skip", sum(1 for v in results.values() if v == "skip"), "fail", len(bad))
    for k, v in list(bad.items())[:20]:
        print(" ", k, v)
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    asyncio.run(main())
