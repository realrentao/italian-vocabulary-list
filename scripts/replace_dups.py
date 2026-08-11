#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Deduplicate the 6000-word list: keep the lowest-rank instance of each
duplicate headword, replace the redundant copy with a higher-frequency Italian
word (hermitdave FrequencyWords, validated against italian-words-dict lemmas with
correct accents) that is NOT already in the set, and attach a Chinese gloss from
MyMemory. Glosses that are not clean CJK are left as a review placeholder.
Audio for replaced ranks is regenerated separately.
"""
import json, re, os, sys, time, unicodedata, urllib.request, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "vocab_data.js")
FREQ = os.path.join(ROOT, "scripts", "it_freq.txt")
DICT = r"C:\Users\迪丽希斯\.workbuddy\binaries\node\workspace\node_modules\italian-words-dict\dist\words.json"
OUT_CHANGES = os.path.join(ROOT, "scripts", "replace_audio.json")
OUT_REVIEW = os.path.join(ROOT, "scripts", "replace_review.json")

src = open(DATA, encoding="utf-8").read()
assert src.startswith("window.VOCAB = "), "unexpected prefix"
data = json.loads(src[len("window.VOCAB = "):].rstrip(";\n"))

norm = lambda s: s.lower().strip()
existing = set()
for lvl in data["order"]:
    for w in data["levels"][lvl]["words"]:
        existing.add(norm(w["word"]))

# ---- clean a dict lemma: Italian graphic accent only on the FINAL vowel ----
def clean_lemma(L):
    if not re.fullmatch(r"[a-zàèéìòù]+", L):
        return None
    chars = list(L)
    for i, ch in enumerate(chars):
        if unicodedata.category(ch) == "Mn":           # combining mark
            continue
        if ch in "àèéìòùáéíóúâêîôû" and i != len(chars) - 1:
            # accent on a non-final vowel -> strip it (erroneous)
            base = {"à": "a", "è": "e", "é": "e", "ì": "i", "ò": "o", "ù": "u",
                    "á": "a", "í": "i", "ó": "o", "ú": "u",
                    "â": "a", "ê": "e", "î": "i", "ô": "o", "û": "u"}[ch]
            chars[i] = base
    return "".join(chars)

def strip_accents(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")

# ---- build strip_map preferring correctly-accented forms ----
strip_map = {}
for raw in json.load(open(DICT, encoding="utf-8")).keys():
    L = clean_lemma(raw)
    if not L:
        continue
    base = strip_accents(L)
    cur = strip_map.get(base)
    if cur is None or (bool(re.search(r"[àèéìòù]$", L)) and not bool(re.search(r"[àèéìòù]$", cur))):
        strip_map[base] = L
print("clean lemma map size:", len(strip_map))

# ---- frequency order ----
freq_words = []
with open(FREQ, encoding="utf-8") as f:
    for line in f:
        p = line.split()
        if p:
            freq_words.append(p[0].lower())

# ---- candidate pool ----
pool, used = [], set()
for h in freq_words:
    cand = strip_map.get(h)
    if not cand or cand in existing or cand in used:
        continue
    if len(cand) < 3 or len(cand) > 14:
        continue
    pool.append(cand); used.add(cand)
    if len(pool) >= 400:
        break
print("candidate pool size:", len(pool))
print("pool preview:", ", ".join(pool[:20]))

# ---- duplicates ----
groups = {}
for lvl in data["order"]:
    for w in data["levels"][lvl]["words"]:
        groups.setdefault(norm(w["word"]), []).append((lvl, w["rank"], w["word"]))
dup_groups = {k: v for k, v in groups.items() if len(v) > 1}
to_replace = []
for k, occ in dup_groups.items():
    for lvl, rank, word in sorted(occ, key=lambda x: x[1])[1:]:
        to_replace.append((lvl, rank, word))
to_replace.sort(key=lambda x: x[1])
print("slots to replace:", len(to_replace))

# ---- translation with clean-gloss filter ----
CJK = re.compile(r"[\u4e00-\u9fff]")
LATIN = re.compile(r"[A-Za-z]")
def translate(it_word):
    url = "https://api.mymemory.translated.net/get?q=" + urllib.parse.quote(it_word) + "&langpair=it%7Czh-CN"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    for _ in range(4):
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                d = json.loads(r.read().decode("utf-8"))
            t = d.get("responseData", {}).get("translatedText", "").strip()
            if t and t.lower() != it_word.lower():
                return t
        except Exception:
            time.sleep(1.2)
    return ""

def is_clean(zh):
    if not zh:
        return False
    if not CJK.search(zh):
        return False
    if LATIN.search(zh):
        return False
    if len(zh) > 12 or " " in zh:
        return False
    if any(c in zh for c in "!.?。，、（）“”'\""):
        return False
    return True

def guess_pos(w):
    if len(w) >= 4 and w[-3:] in ("are", "ere", "ire", "orre", "urre"):
        return "v."
    if w.endswith("mente"):
        return "avv."
    if w.endswith(("zione", "sione")):
        return "s.f."
    if w.endswith(("tà", "ità")):
        return "s.f."
    if w.endswith(("ore", "ismo", "ista", "aggio")):
        return "s.m."
    if w.endswith(("oso", "osa", "abile", "ibile", "ale", "ese", "evo",
                   "ico", "ica", "igo", "iga", "ivo", "iva")):
        return "agg."
    if w.endswith("e"):
        return "s."
    if w.endswith(("a", "o")):
        return "s."
    return "—"

changes, review = [], []
pool_iter = iter(pool)
for (lvl, rank, oldword) in to_replace:
    newword = next(pool_iter)
    zh = translate(newword)
    if not is_clean(zh):
        zh2 = translate(newword)
        zh = zh2 if is_clean(zh2) else ""
    pos = guess_pos(newword)
    meaning = zh if zh else "（高频补充词，释义待补充）"
    for w in data["levels"][lvl]["words"]:
        if w["rank"] == rank:
            w["word"] = newword
            w["meaning"] = meaning
            w["pos"] = pos
            w["notes"] = "高频补充词（替换重复项 “%s”）" % oldword
            w["examples"] = []
            w["audio"] = "audio/%s/%s.mp3" % (lvl, str(rank).zfill(4))
            break
    rec = {"level": lvl, "rank": rank, "old": oldword, "new": newword, "pos": pos, "meaning": meaning}
    changes.append(rec)
    if not zh:
        review.append(rec)
    time.sleep(0.25)

with open(DATA, "w", encoding="utf-8") as f:
    f.write("window.VOCAB = ")
    json.dump(data, f, ensure_ascii=False, indent=1)
    f.write(";\n")
json.dump(changes, open(OUT_CHANGES, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
json.dump(review, open(OUT_REVIEW, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

after = set(); collision = 0
for lvl in data["order"]:
    for w in data["levels"][lvl]["words"]:
        if norm(w["word"]) in after:
            collision += 1
        after.add(norm(w["word"]))
print("\nremaining duplicate collisions:", collision)
print("distinct headwords now:", len(after), "/ total", data["total"])
print("clean glosses:", len(changes) - len(review), "| placeholders (review):", len(review))
print("\n=== sample replacements ===")
for c in changes[:18]:
    print("  %s #%04d  %s -> %s [%s] %s" % (c["level"], c["rank"], c["old"], c["new"], c["pos"], c["meaning"]))
