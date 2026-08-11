#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Re-translate replacement words whose gloss was noisy/empty, using a stricter
clean-gloss filter (short CJK only). Does not regress already-clean glosses.
"""
import json, os, time, re, urllib.request, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "vocab_data.js")
CHANGES = os.path.join(ROOT, "scripts", "replace_audio.json")
OUT_REVIEW = os.path.join(ROOT, "scripts", "replace_review.json")

src = open(DATA, encoding="utf-8").read()
data = json.loads(src[len("window.VOCAB = "):].rstrip(";\n"))
changes = json.load(open(CHANGES, encoding="utf-8"))

CJK = re.compile(r"[\u4e00-\u9fff]")
LATIN = re.compile(r"[A-Za-z]")
BAD = set("!?。，、（）“”'\"；：,.~-+*/=")

def is_clean(zh):
    if not zh:
        return False
    zh = zh.strip()
    if not CJK.search(zh) or LATIN.search(zh):
        return False
    if " " in zh or len(zh) > 8:
        return False
    if any(c in BAD for c in zh):
        return False
    return True

def translate(it_word):
    url = "https://api.mymemory.translated.net/get?q=" + urllib.parse.quote(it_word) + "&langpair=it%7Czh-CN"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    for _ in range(5):
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                d = json.loads(r.read().decode("utf-8"))
            t = d.get("responseData", {}).get("translatedText", "").strip()
            if t and t.lower() != it_word.lower():
                return t
        except Exception:
            time.sleep(1.5)
    return ""

# index words by (level, rank)
idx = {}
for lvl in data["order"]:
    for w in data["levels"][lvl]["words"]:
        idx[(lvl, w["rank"])] = w

still_bad = []
upgraded = 0
for c in changes:
    key = (c["level"], c["rank"])
    w = idx.get(key)
    if not w:
        continue
    if is_clean(w["meaning"]):
        continue  # already good, don't regress
    zh = translate(c["new"])
    if is_clean(zh):
        w["meaning"] = zh
        upgraded += 1
    else:
        w["meaning"] = "（高频补充词，释义待补充）"
        still_bad.append({"level": c["level"], "rank": c["rank"], "new": c["new"]})
    time.sleep(0.6)

with open(DATA, "w", encoding="utf-8") as f:
    f.write("window.VOCAB = ")
    json.dump(data, f, ensure_ascii=False, indent=1)
    f.write(";\n")
json.dump(still_bad, open(OUT_REVIEW, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

print("upgraded glosses:", upgraded)
print("still placeholder:", len(still_bad))
for b in still_bad:
    print("  ", b["level"], "#%04d" % b["rank"], b["new"])
