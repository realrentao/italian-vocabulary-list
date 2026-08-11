#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Supply accurate Chinese glosses + part-of-speech for the replacement words
whose machine translation was noisy/empty, and refine one verbose gloss.
Keyed by the (corrected) Italian headword.
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "vocab_data.js")

MANUAL = {
    "pero":         ("梨树", "s.m."),     # pear tree (però=but is different)
    "lena":         ("力气；喘息", "s.f."),
    "rancore":      ("怨恨", "s.m."),
    "degno":        ("值得的", "agg."),
    "multa":        ("罚款", "s.f."),
    "colonna":      ("柱子；专栏", "s.f."),
    "selvaggio":    ("野生的", "agg."),
    "goccia":       ("水滴", "s.f."),
    "cava":         ("采石场", "s.f."),
    "compromesso":  ("妥协", "s.m."),
    "emozione":     ("情感", "s.f."),
    "metropolitana":("地铁", "s.f."),
    "diamante":     ("钻石", "s.m."),
    "applauso":     ("掌声", "s.m."),
    "volontario":   ("志愿者", "s.m."),
    "web":          ("网络", "s.f."),
    "bagnato":      ("湿的", "agg."),
    "supervisore":  ("主管", "s.m."),
    "ego":          ("自我", "s.m."),
    "asso":         ("王牌", "s.m."),
    "hobby":        ("爱好", "s.m."),
    "bowling":      ("保龄球", "s.m."),
    "iniezione":    ("注射", "s.f."),
    "espresso":     ("浓缩咖啡", "s.m."),
    "metrò":        ("地铁", "s.m."),     # refine verbose MT gloss
}

src = open(DATA, encoding="utf-8").read()
data = json.loads(src[len("window.VOCAB = "):].rstrip(";\n"))

applied = 0
for lvl in data["order"]:
    for w in data["levels"][lvl]["words"]:
        if w["word"] in MANUAL:
            zh, pos = MANUAL[w["word"]]
            w["meaning"] = zh
            w["pos"] = pos
            w["notes"] = "高频补充词（替换重复项）"
            applied += 1

with open(DATA, "w", encoding="utf-8") as f:
    f.write("window.VOCAB = ")
    json.dump(data, f, ensure_ascii=False, indent=1)
    f.write(";\n")

# verify no placeholders remain
ph = [w["word"] for lvl in data["order"] for w in data["levels"][lvl]["words"]
      if "释义待补充" in w["meaning"]]
print("manual glosses applied:", applied)
print("remaining placeholders:", len(ph), ph)
