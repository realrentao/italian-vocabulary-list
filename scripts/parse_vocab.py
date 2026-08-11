#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Parse italiano_vocab_6000 markdown tables into a JS data file for the learning site.

Also repairs missing Italian grave accents on headwords:
  - entries explicitly flagged by the source as "无重音变体（标准拼写 X）" or "X 无重音变体"
    are corrected to the standard spelling X (authoritative);
  - other unaccented oxytone headwords whose correctly-accented form already appears
    elsewhere in the source (notes/examples/sibling entries) are corrected too,
    EXCEPT a small blocklist of words whose unaccented form is itself a valid different
    Italian word (papa, casino, faro) to avoid corrupting correct spellings.
"""
import re, json, os

SRC_DIR = r"C:\Users\迪丽希斯\OneDrive\Desktop\italiano_vocab_6000"
OUT_DIR = r"D:\workbuddy工作区\2026-08-11-14-03-19\italian-vocab-site\data"
LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"]

# (Italian run)(Chinese run) pairs, e.g. "io e tu 我和你"
PAIR_RE = re.compile(r'([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ ,.\'"’()\-]*?)([一-鿿].*?)(?=$|；|$)')
CJK_RE = re.compile(r'[一-鿿]')

GRAVE = {'a': 'à', 'e': 'è', 'i': 'ì', 'o': 'ò', 'u': 'ù'}
ACC = set('àèéìòùáéíóúâêîôû')
def has_accent(s):
    return any(c in ACC for c in s)

# Source annotations marking the standard (accented) spelling:
ANN_A = re.compile(r'无重音变体（标准(?:拼写|cioè)?\s*([A-Za-zàèéìòùáíóúâêîôû\']+)）')
ANN_B = re.compile(r'([A-Za-zàèéìòùÁÉÍÓÚ\']+)\s*的?无重音变体')

# Unaccented headwords that are themselves valid Italian words (different meaning) -> do NOT auto-accent.
EXCLUDE = {"papa", "casino", "faro"}


def split_examples(notes):
    """Extract (it, zh) example pairs from the 说明/搭配 column."""
    examples = []
    if not notes:
        return examples
    for chunk in re.split(r'[；;]', notes):
        chunk = chunk.strip()
        if not chunk:
            continue
        for m in PAIR_RE.finditer(chunk):
            it = m.group(1).strip().rstrip('：:').strip()
            zh = m.group(2).strip()
            it = it.strip(' ,.\'"’()')
            if it and zh and len(it) <= 60:
                examples.append({"it": it, "zh": zh})
    seen = set(); out = []
    for e in examples:
        if e["it"] not in seen:
            seen.add(e["it"]); out.append(e)
    return out


def parse_file(level):
    path = os.path.join(SRC_DIR, f"{level}.md")
    words = []
    title = ""
    with open(path, encoding="utf-8") as f:
        lines = f.readlines()
    for line in lines:
        line = line.rstrip("\n")
        if line.startswith("# ") and not title:
            title = line[2:].strip()
            continue
        if not line.startswith("|"):
            continue
        cells = [c.strip() for c in line.split("|")]
        if len(cells) >= 7:
            cells = cells[1:-1]
        if len(cells) != 5:
            continue
        rank_s, word, pos, meaning, notes = cells
        if not rank_s.isdigit():
            continue
        rank = int(rank_s)
        examples = split_examples(notes)
        words.append({
            "rank": rank,
            "word": word,
            "pos": pos,
            "meaning": meaning,
            "notes": notes,
            "examples": examples,
            "audio": f"audio/{level}/{rank:04d}.mp3",
        })
    return title, words


def fix_accents(data, full_text):
    """Repair missing grave accents in headwords. Returns list of changes."""
    changes = []
    for level in LEVELS:
        for w in data["levels"][level]["words"]:
            word = w["word"]
            notes = w["notes"]
            new = None
            a = ANN_A.search(notes) or ANN_B.search(notes)
            if a:
                std = a.group(1)
                if std.lower() != word.lower():
                    new = std.lower() if std[:1].isupper() else std
            elif (not has_accent(word) and len(word) >= 3 and word[-1] in GRAVE
                  and word not in EXCLUDE):
                cand = word[:-1] + GRAVE[word[-1]]
                if re.search(r'(?<![A-Za-z])' + re.escape(cand) + r'(?![A-Za-zàèéìòù])', full_text):
                    new = cand
            if new and new != word:
                changes.append({"level": level, "rank": w["rank"], "old": word, "new": new})
                w["word"] = new
    return changes


def main():
    data = {"levels": {}, "order": LEVELS, "total": 0}
    for level in LEVELS:
        title, words = parse_file(level)
        data["levels"][level] = {"title": title, "words": words}
        data["total"] += len(words)
        print(f"{level}: {len(words)} words  (title: {title[:30]}...)")
    full_text = "\n".join(
        open(os.path.join(SRC_DIR, f"{l}.md"), encoding="utf-8").read() for l in LEVELS)
    changes = fix_accents(data, full_text)
    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, "vocab_data.js")
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("window.VOCAB = ")
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write(";\n")
    with open(os.path.join(os.path.dirname(__file__), "audio_regen.json"),
              "w", encoding="utf-8") as f:
        json.dump(changes, f, ensure_ascii=False, indent=1)
    print(f"\nWrote {out_path}  total words={data['total']}")
    print(f"Accent fixes applied: {len(changes)}")
    for c in changes:
        print(f"  {c['level']} #{c['rank']:04d}  {c['old']} -> {c['new']}")


if __name__ == "__main__":
    main()
