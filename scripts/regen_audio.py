#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Regenerate edge-tts audio ONLY for the words whose spelling was corrected (accent fixes)."""
import asyncio, json, os, edge_tts

VOICE = "it-IT-ElsaNeural"
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO_DIR = os.path.join(BASE, "audio")
CHANGES = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "audio_regen.json"), encoding="utf-8"))

SEM = asyncio.Semaphore(12)

async def gen_one(item):
    level, rank, word = item["level"], item["rank"], item["new"]
    path = os.path.join(AUDIO_DIR, level, f"{rank:04d}.mp3")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for attempt in range(3):
        try:
            comm = edge_tts.Communicate(word, VOICE)
            await comm.save(path)
            return True
        except Exception as e:
            if attempt == 2:
                print(f"FAIL {level}/{rank:04d} {word}: {e}")
                return False

async def main():
    tasks = [gen_one(it) for it in CHANGES]
    results = await asyncio.gather(*tasks)
    ok = sum(1 for r in results if r)
    print(f"Regenerated audio: {ok}/{len(CHANGES)} OK")

if __name__ == "__main__":
    asyncio.run(main())
