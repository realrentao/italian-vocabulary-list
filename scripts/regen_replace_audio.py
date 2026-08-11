#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Regenerate edge-tts audio for the 94 duplicate-replacement slots.
Reads scripts/replace_audio.json (level, rank, new). Overwrites the existing
audio/<level>/<rank4>.mp3 with the corrected word's pronunciation.
"""
import json, os, asyncio, edge_tts

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHANGES = os.path.join(ROOT, "scripts", "replace_audio.json")
AUDIO = os.path.join(ROOT, "audio")
VOICE = "it-IT-ElsaNeural"

changes = json.load(open(CHANGES, encoding="utf-8"))

async def gen(level, rank, word):
    path = os.path.join(AUDIO, level, "%04d.mp3" % rank)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for attempt in range(4):
        try:
            comm = edge_tts.Communicate(word, VOICE)
            await comm.save(path)
            return True
        except Exception:
            await asyncio.sleep(1.5)
    return False

async def main():
    ok = 0; fail = 0
    for c in changes:
        good = await gen(c["level"], c["rank"], c["new"])
        ok += good; fail += (not good)
    print("audio regenerated ok=%d fail=%d" % (ok, fail))

asyncio.run(main())
