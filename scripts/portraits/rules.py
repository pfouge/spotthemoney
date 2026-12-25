"""Portrait rules that need no network and no image library, so test_rules.py can check them offline:
which licenses may be used, the credit line, who a Wikidata person is, and where to crop.
"""
from __future__ import annotations

import html
import re
import unicodedata

CANVAS = 400          # profile header image, square
THUMB = 96            # list avatar, square
PIPELINE_VERSION = 1  # raise it when the output changes, so every portrait is made again

# ---- Licenses ----------------------------------------------------------------------------------
# Only these. NonCommercial and NoDerivatives never match: the site carries ads, and a cutout is a
# changed version of the photo. GFDL-only, "attribution" and unknown templates are refused too.
_CC = re.compile(r"^cc[ -]by(-sa)?[ -](\d\.\d)(?:[ -][a-z]{2,3})?$")


def license_kind(code: str | None, short: str | None = None) -> str | None:
    """'pd', 'cc0', 'by', 'by-sa', or None when the license may not be used."""
    for raw in (code, short):
        s = (raw or "").strip().lower()
        if not s:
            continue
        if "nc" in re.split(r"[ -]", s) or "nd" in re.split(r"[ -]", s):
            return None
        if s in ("cc0", "cc-zero", "cc0 1.0"):
            return "cc0"
        if s == "pd" or s.startswith("pd-") or s.startswith("public domain"):
            return "pd"
        m = _CC.match(s)
        if m:
            return "by-sa" if m.group(1) else "by"
    return None


def plain(text: str | None) -> str:
    """Commons returns HTML in the author field: tags out, entities read, white space collapsed."""
    t = re.sub(r"<(script|style)\b.*?</\1>", " ", text or "", flags=re.S | re.I)
    t = html.unescape(re.sub(r"<[^>]+>", " ", t))
    t = "".join(c for c in t if unicodedata.category(c)[0] != "C" or c in "\n\t ")
    return re.sub(r"\s+", " ", t).strip()


def attribution(author: str, license_name: str, kind: str, host: str) -> tuple[str, bool]:
    """The credit line and whether the license requires it. A cutout is a changed version, and
    CC BY and BY-SA ask that changes be stated; a BY-SA cutout is itself under the same license."""
    required = kind in ("by", "by-sa")
    text = f"Photo: {author}, {license_name} via {host}."
    if required:
        text += " Background removed and cropped."
    if kind == "by-sa":
        text += " This version is under the same license."
    return text, required


# ---- Identity ----------------------------------------------------------------------------------
def norm_name(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def pick_person(name: str, candidates: list[dict]) -> tuple[dict | None, str]:
    """candidates: people Wikidata ties to the company that carries the filer's company CIK
    ({qid, names, human}). Exactly one must bear the configured name; anything else is a no."""
    want = norm_name(name)
    hits = {c["qid"]: c for c in candidates if c.get("human") and want in {norm_name(n) for n in c["names"]}}
    if len(hits) == 1:
        return next(iter(hits.values())), "one person of that name is tied to the company"
    if not hits:
        return None, "nobody of that name is tied to the company in Wikidata"
    return None, f"{len(hits)} people of that name are tied to the company"


# ---- Crop --------------------------------------------------------------------------------------
EYE_Y = 0.42        # eye line, share of the canvas from the top
FACE_H = 0.40       # detected face box (hairline to chin), share of the canvas height
MAX_ENLARGE = 1.45  # how far past FACE_H the head may grow to hide a cut edge of the source
MAX_UPSCALE = 1.6   # source pixels may be enlarged at most this much


def crop_box(size: tuple[int, int], face: tuple[float, float, float, float], eyes: tuple[float, float],
             touches: dict[str, bool]) -> tuple[tuple[float, float, float, float] | None, str]:
    """The square of the source to show, as (left, top, right, bottom) in source pixels.

    face = x, y, w, h of the face; eyes = the point between the eyes; touches = which edges of the
    source the cutout runs into. A cutout that is cut off by the source's edge must not show that cut:
    the square's bottom is always on or above the source's bottom, and a side the figure runs into is
    kept outside the square. The head grows a little when that is needed, and past a limit the photo
    is refused (it can be placed by hand in overrides.json).
    """
    w, h = size
    ex, ey = eyes
    want = face[3] / FACE_H
    side = want
    side = min(side, (h - ey) / (1 - EYE_Y))              # bottom flush with the chest
    if touches.get("left"):
        side = min(side, ex * 2)
    if touches.get("right"):
        side = min(side, (w - ex) * 2)
    if touches.get("top"):
        return None, "the top of the head is cut off in the source"
    if side <= 0 or want / side > MAX_ENLARGE:
        return None, "the source is framed too tightly for a head-and-shoulders crop"
    if CANVAS / side > MAX_UPSCALE:
        return None, "the source is too small"
    left, top = ex - side / 2, ey - side * EYE_Y
    return (left, top, left + side, top + side), "ok"
