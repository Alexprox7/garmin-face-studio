"""Make the "Clawd" project: the clawd template plus the Clawd animations.

    python studio/fetch_clawd.py

Clawd is Anthropic's mascot and its animations are not ours to redistribute, so the template ships
without them. They are downloaded from the Clawdmeter repository (HermannBjorgvin/Clawdmeter) at a
pinned commit, checked against known hashes and converted with sprites.py. The result is saved as
studio/projects/Clawd.json (git-ignored; open it with "Apri"). If the Clawdmeter bridge is installed
on this PC (~/.clawdwatch/config.json), its private channel goes into the project's data source.
"""
import hashlib, json, urllib.request
from pathlib import Path

import sprites

COMMIT = "c18bcc3f3cfeb5081c2759d6261d79e5bbc34ffa"
URL = "https://raw.githubusercontent.com/HermannBjorgvin/Clawdmeter/" + COMMIT + "/research/clawd-official/"
ANIMS = {  # template name: (file, sha256)
    "IDLE": ("Clawd-Waving.gif", "16b6d33c9bb06248206c61671c010bb73bf9880981b74d0ca2cfec16f56a7f22"),
    "ALERT": ("Clawd-Jumping.gif", "06378e8f4a53bbce7fced82599d91e3cafdbc15ca999c886a2aacc50b1621b1b"),
    "LAPTOP": ("Clawd-Laptop.lottie.json", "c3ff42ac936dd60a37b187745bbc8fe66370c81fe9053b22c3fcd9cd7e0684a2"),
    "MAGNIFIER": ("Clawd-Magnifier.gif", "8470d42d30001a1a214579d270c458b9952592b2583bce473143a2aef20f2c44"),
    "CRAB": ("Clawd-CrabWalking.gif", "a30f029d3df75d72bb11c13e84b6ae51ecbbdeb4ab70a0274eb169fa5909a95f"),
}
PALETTE = ["#2E2E2E", "#D97757", "#BF694D", "#8B8B8B"]  # ink, body, shade, props
ROOT = Path(__file__).resolve().parent
TEMPLATE, PROJECT = ROOT / "templates" / "clawd.json", ROOT / "projects" / "Clawd.json"
CONFIG = Path.home() / ".clawdwatch" / "config.json"


def main():
    t = json.loads(TEMPLATE.read_text(encoding="utf-8"))
    for name, (file, sha) in ANIMS.items():
        data = urllib.request.urlopen(URL + file, timeout=30).read()
        if hashlib.sha256(data).hexdigest() != sha:
            raise SystemExit(f"{file}: unexpected content, nothing saved")
        t["sprites"][name] = sprites.convert(data, file, 55, 37, PALETTE)
        print(name, t["sprites"][name]["bytes"], "byte")
    if CONFIG.exists():
        topic = json.loads(CONFIG.read_text())["topic"]
        for s in t["sources"]:
            s["url"] = s["url"].replace("IL-TUO-CANALE", topic)
        print("canale Clawdmeter:", topic)
    t["name"] = "Clawd"
    PROJECT.parent.mkdir(exist_ok=True)
    PROJECT.write_text(json.dumps(t, ensure_ascii=False, indent=1), encoding="utf-8")
    print("Pronto: nello Studio, Apri -> Clawd")


if __name__ == "__main__":
    main()
