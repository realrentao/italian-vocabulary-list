#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate edge-tts (it-IT-ElsaNeural, female) audio for every headword.
Resumable: skips files that already exist. Run with network access (outside sandbox)."""
import asyncio, edge_tts, os, sys, time

DATA_JS = r"D:\workbuddy工作区\2026-08-11-14-03-19\italian-vocab-site\data\vocab_data.js"
BASE = r"D:\workbuddy工作区\2026-08-11-14-03-19\italian-vocab-site"
VOICE = "it-IT-ElsaNeural"
CONCURRENCY = 16

def load_words():
    ns = {"window": __import__("types").SimpleNamespace()}
    code = open(DATA_JS, encoding="utf-8").read()
    exec(code, ns)
    V = ns["window"].VOCAB
    out = []
    for lvl in V["order"]:
        for w in V["levels"][lvl]["words"]:
            out.append((lvl, w["rank"], w["word"], w["audio"]))
    return out

semaphore = asyncio.Semaphore(CONCURRENCY)
stats = {"done": 0, "skip": 0, "fail": 0}
lock = asyncio.Lock()
start = time.time()

async def gen_one(item):
    lvl, rank, word, rel = item
    path = os.path.join(BASE, rel)
    async with semaphore:
        if os.path.exists(path) and os.path.getsize(path) > 0:
            async with lock:
                stats["skip"] += 1
            return
        for attempt in range(3):
            try:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                comm = edge_tts.Communicate(word, VOICE)
                await comm.save(path)
                async with lock:
                    stats["done"] += 1
                    if stats["done"] % 200 == 0:
                        print(f"[progress] generated={stats['done']} skip={stats['skip']} fail={stats['fail']} t={int(time.time()-start)}s", flush=True)
                return
            except Exception as e:
                if attempt == 2:
                    async with lock:
                        stats["fail"] += 1
                        print(f"[fail] {lvl} {rank} {word!r}: {e}", flush=True)
                else:
                    await asyncio.sleep(1.5)

async def main():
    words = load_words()
    print(f"Total words to process: {len(words)}", flush=True)
    tasks = [gen_one(w) for w in words]
    await asyncio.gather(*tasks)
    print(f"DONE generated={stats['done']} skip={stats['skip']} fail={stats['fail']} total_time={int(time.time()-start)}s", flush=True)

if __name__ == "__main__":
    asyncio.run(main())
