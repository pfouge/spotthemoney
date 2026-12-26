#!/usr/bin/env python3
"""Portrait cutouts for member and insider pages (2026-12-25). README.md in this folder explains it.

  python build.py                         every member and listed insider, into the repo
  python build.py --only bioguide:G000583,cik:0001197649 --force
  python build.py --shard 0/8 --out part  one part of the work, for the workflow
  python build.py merge part-0 part-1 ... put the parts together in the repo
  python build.py sheet sheet.png         a contact sheet of what the repo holds, to look over

Output: web/public/portraits/*.webp (400 and 96 px, transparent) and web/src/data/portraits.json.
The site reads only those. A person with no usable portrait is left out and the page shows initials.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import pathlib
import sys
import time
import urllib.parse

import rules

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parents[1]
IMAGES = REPO / "web/public/portraits"
MANIFEST = REPO / "web/src/data/portraits.json"
YUNET = HERE / "models/face_detection_yunet_2023mar.onnx"
RAW = "https://raw.githubusercontent.com/unitedstates"
UA = "spotthemoney.com portraits (+https://spotthemoney.com/contact/)"
FORMER_SINCE = "2025-01-01"  # former members whose last term ended on or after this day
WORK_MAX = 1100              # longest side the matting works at


class Refused(Exception):
    """This person gets no portrait, for the reason given."""


# ---- Network -------------------------------------------------------------------------------------
def get(url: str, params: dict | None = None, ok404: bool = False):
    import requests
    for i in range(4):
        try:
            r = requests.get(url, params=params, headers={"User-Agent": UA, "Accept": "*/*"}, timeout=60)
            if r.status_code == 404 and ok404:
                return None
            if r.status_code in (429, 500, 502, 503, 504):
                raise IOError(f"HTTP {r.status_code}")
            r.raise_for_status()
            return r
        except (IOError, requests.ConnectionError, requests.Timeout) as e:
            if i == 3 or (getattr(e, "response", None) is not None and e.response.status_code < 429):
                raise
            time.sleep(5 * 3 ** i)


def sparql(query: str) -> list[dict]:
    time.sleep(1)
    j = get("https://query.wikidata.org/sparql", {"query": query, "format": "json"}).json()
    return [{k: v["value"] for k, v in b.items()} for b in j["results"]["bindings"]]


def commons_file(title: str, pd_only: bool = False) -> tuple[bytes, dict]:
    """One Commons file with its license, or Refused."""
    title = title.removeprefix("File:").replace("_", " ")
    j = get("https://commons.wikimedia.org/w/api.php", {
        "action": "query", "format": "json", "formatversion": 2, "titles": f"File:{title}", "prop": "imageinfo",
        "iiprop": "url|sha1|extmetadata", "iiurlwidth": 1600}).json()
    info = (j["query"]["pages"][0].get("imageinfo") or [None])[0]
    if not info:
        raise Refused(f"no such file on Commons: {title}")
    m = {k: v.get("value", "") for k, v in info["extmetadata"].items()}
    kind = rules.license_kind(m.get("License"), m.get("LicenseShortName"))
    name = rules.plain(m.get("LicenseShortName"))
    if not kind or (pd_only and kind not in ("pd", "cc0")):
        raise Refused(f"license not usable here: {name or 'none stated'} ({title})")
    author = rules.plain(m.get("Attribution")) or rules.plain(m.get("Artist"))
    if not author:
        if kind in ("by", "by-sa"):
            raise Refused(f"no author stated, and the license needs one ({title})")
        author = "Unknown author"
    if kind in ("by", "by-sa") and not str(m.get("LicenseUrl", "")).startswith("http"):
        raise Refused(f"the license has no link, and the credit needs one ({title})")
    if len(author) > 160:
        raise Refused(f"the author field is not a plain name; add a check by hand ({title})")
    text, required = rules.attribution(author, name, kind, "Wikimedia Commons")
    return get(info.get("thumburl") or info["url"]).content, {
        "sourceUrl": info["descriptionurl"], "author": author, "license": name,
        "licenseUrl": m.get("LicenseUrl") or None, "via": "Wikimedia Commons", "attributionText": text, "attributionRequired": required}


def file_of(p18: str) -> str:
    return urllib.parse.unquote(p18.rsplit("/", 1)[-1])


# ---- People and their source photo ---------------------------------------------------------------
def members() -> list[dict]:
    out = {}
    for f in ("legislators-current.json", "legislators-historical.json"):
        for p in get(f"{RAW}/congress-legislators/gh-pages/{f}").json():
            if f.endswith("historical.json") and p["terms"][-1]["end"] < FORMER_SINCE:
                continue
            b = p["id"]["bioguide"]
            n = p["name"]
            out[b] = {"key": f"bioguide:{b}", "bioguide": b, "name": n.get("official_full") or f"{n['first']} {n['last']}"}
    return [out[b] for b in sorted(out)]


def insiders() -> list[dict]:
    return [{"key": f"cik:{p['cik']}", **p} for p in json.loads((HERE / "insiders.json").read_text())["people"]]


def member_source(p: dict) -> tuple[bytes, dict]:
    b = p["bioguide"]
    r = get(f"{RAW}/images/gh-pages/congress/original/{b}.jpg", ok404=True)
    if r is not None:
        meta = get(f"{RAW}/images/gh-pages/congress/metadata/{b}.yaml", ok404=True)
        lines = dict(l.split(":", 1) for l in (meta.text if meta else "").splitlines() if ":" in l)
        author = lines.get("name", "").strip().strip("'\"") or "Official portrait"
        link = lines.get("link", "").strip().strip("'\"")
        return r.content, {
            "sourceUrl": link if link.startswith("http") else f"https://github.com/unitedstates/images/blob/gh-pages/congress/original/{b}.jpg",
            "author": author, "license": "Public domain", "licenseUrl": None, "via": "unitedstates/images",
            "attributionText": rules.attribution(author, "Public domain", "pd", "unitedstates/images")[0],
            "attributionRequired": False}
    # Not in the project: the Wikidata person with this exact Bioguide ID, public-domain files only.
    rows = sparql(f'SELECT DISTINCT ?p ?img WHERE {{ ?p wdt:P1157 "{b}"; wdt:P31 wd:Q5; wdt:P18 ?img }}')
    if len({x["p"] for x in rows}) != 1:
        raise Refused("no official portrait in unitedstates/images and no single Wikidata match")
    return commons_file(file_of(rows[0]["img"]), pd_only=True)


def insider_source(p: dict) -> tuple[bytes, dict]:
    ciks = " ".join(f'"{c}" "{c.lstrip("0")}"' for c in p["companyCiks"])
    # People tied to a company that carries the SEC number (P5531): its chief executive, chair,
    # director, founder or board member; or the person's own employer or owned company.
    rows = sparql(f"""SELECT DISTINCT ?p ?name ?img WHERE {{
      VALUES ?cik {{ {ciks} }} ?co wdt:P5531 ?cik .
      {{ ?co (p:P169/ps:P169)|(p:P488/ps:P488)|(p:P1037/ps:P1037)|(p:P112/ps:P112)|(p:P3320/ps:P3320) ?p }}
      UNION {{ ?p (p:P108/ps:P108)|(p:P1830/ps:P1830) ?co }}
      ?p wdt:P31 wd:Q5 ; rdfs:label|skos:altLabel ?name . FILTER(LANG(?name) IN ("en","mul"))
      OPTIONAL {{ ?p wdt:P18 ?img }} }}""")
    people: dict[str, dict] = {}
    for x in rows:
        c = people.setdefault(x["p"], {"qid": x["p"].rsplit("/", 1)[-1], "names": set(), "img": x.get("img"), "human": True})
        c["names"].add(x["name"])
    hit, why = rules.pick_person(p["name"], list(people.values()))
    if not hit:
        raise Refused(why)
    if not hit["img"]:
        raise Refused(f"Wikidata {hit['qid']} has no picture")
    data, meta = commons_file(file_of(hit["img"]))
    return data, {**meta, "wikidata": hit["qid"]}


# ---- Imaging -------------------------------------------------------------------------------------
_session = None


def cut_out(img, session=None):
    """RGBA cutout: birefnet-portrait finds the person, closed-form matting refines hair and
    shoulders, and foreground estimation takes the old background's color out of soft edges."""
    import cv2
    import numpy as np
    from PIL import Image
    from rembg import new_session, remove
    global _session
    if session is None:
        session = _session = _session or new_session("birefnet-portrait")
    e = max(5, round(max(img.size) * 0.011))
    out = np.array(remove(img, session=session, alpha_matting=True, alpha_matting_foreground_threshold=240,
                          alpha_matting_background_threshold=12, alpha_matting_erode_size=e).convert("RGBA"))
    a = out[:, :, 3]
    # One person: keep the largest solid shape and what is attached to it, drop specks and haze.
    n, lab, stats, _ = cv2.connectedComponentsWithStats((a > 127).astype("uint8"), connectivity=8)
    if n < 2:
        raise Refused("no person found")
    main = (lab == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))).astype("uint8")
    reach = cv2.dilate(main, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (4 * e + 1, 4 * e + 1)))
    lut = np.clip((np.arange(256) - 10) * 255.0 / 235.0, 0, 255).round().astype("uint8")
    out[:, :, 3] = cv2.LUT(a, lut) * reach
    out[out[:, :, 3] == 0] = 0
    return Image.fromarray(out, "RGBA")


def find_face(img):
    import cv2
    import numpy as np
    bgr = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)
    det = cv2.FaceDetectorYN.create(str(YUNET), "", img.size, 0.7, 0.3, 50)
    _, faces = det.detect(bgr)
    if faces is None or not len(faces):
        raise Refused("no face found; set face and eyes in overrides.json")
    faces = sorted(faces, key=lambda f: -f[2] * f[3])
    if len(faces) > 1 and faces[1][2] * faces[1][3] > 0.25 * faces[0][2] * faces[0][3]:
        raise Refused("more than one face in the photo")
    f = faces[0]
    return tuple(map(float, f[:4])), (float(f[4] + f[6]) / 2, float(f[5] + f[7]) / 2)


def load(data: bytes):
    from PIL import Image, ImageCms, ImageOps
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(data)))
    icc = img.info.get("icc_profile")
    if icc and img.mode in ("RGB", "L", "CMYK"):
        try:
            img = ImageCms.profileToProfile(img, ImageCms.ImageCmsProfile(io.BytesIO(icc)), ImageCms.createProfile("sRGB"), outputMode="RGB")
        except ImageCms.PyCMSError:
            pass
    img = img.convert("RGB")
    img.info.pop("icc_profile", None)
    if max(img.size) > WORK_MAX:
        img.thumbnail((WORK_MAX, WORK_MAX), Image.LANCZOS)
    return img


def round_shoulders(cut, touches, floor):
    """A photo cut at the shoulders, shown smaller, would have straight vertical sides. Each cut side is
    given a shoulder: a quarter ellipse from the figure's own outline down to the bottom of the frame."""
    import numpy as np
    from PIL import Image
    px = np.array(cut)
    w, r = cut.width, round(cut.width * 0.24)
    yy = np.arange(cut.height)[:, None]
    for side in ("left", "right"):
        if not touches[side]:
            continue
        col = px[:, r if side == "left" else w - 1 - r, 3] > 127
        ry = max(1.0, floor - float(np.argmax(col))) if col.any() else 1.0
        dx = (r - np.arange(r) - 0.5) / r  # 1 at the edge, 0 at the figure's own outline
        line = floor - ry * np.sqrt(1 - dx ** 2)
        keep = np.clip(yy - line + 0.5, 0, 1)
        part = px[:, :r, 3] if side == "left" else px[:, ::-1, 3][:, :r]
        part[:] = (part * keep).round().astype("uint8")
    px[px[:, :, 3] == 0] = 0
    return Image.fromarray(px, "RGBA")


def compose(cut, face, eyes):
    """The 400 px portrait: same eye line and head size for everyone, bottom flush at the chest."""
    import numpy as np
    from PIL import Image
    a = np.asarray(cut)[:, :, 3] > 127
    share = lambda edge: float(edge.mean())
    # Judge the sides over the lower half, where shoulders are.
    low = a[a.shape[0] // 2:]
    touches = {"left": share(low[:, 0]) > 0.03, "right": share(low[:, -1]) > 0.03, "top": share(a[0]) > 0.03}
    head_top = float(np.argmax(a.any(axis=1)))
    box, why = rules.crop_box(cut.size, face, eyes, touches, head_top)
    if box is None:
        raise Refused(why)
    if why == "shrunk":
        cut = round_shoulders(cut, touches, box[3])
    pad = [max(0, int(-box[0]) + 2), max(0, int(-box[1]) + 2), max(0, int(box[2] - cut.width) + 2)]
    big = Image.new("RGBA", (cut.width + pad[0] + pad[2], cut.height + pad[1]), (0, 0, 0, 0))
    big.paste(cut, (pad[0], pad[1]))
    b = (box[0] + pad[0], box[1] + pad[1], box[2] + pad[0], min(box[3] + pad[1], big.height))
    out = big.resize((rules.CANVAS, rules.CANVAS), Image.LANCZOS, box=b)
    al = np.asarray(out)[:, :, 3]
    if float((al[-1] > 200).mean()) < 0.35:
        raise Refused("the figure does not fill the bottom of the frame")
    if not 0.25 < float((al > 127).mean()) < 0.93:
        raise Refused("the cutout is too small or did not remove the background")
    return out


def make(p: dict, over: dict, old: dict | None, images: pathlib.Path, force: bool) -> dict:
    from PIL import Image
    if over.get("skip"):
        raise Refused(f"skipped by hand: {over['skip']}")
    if over.get("commonsFile"):
        data, meta = commons_file(over["commonsFile"], pd_only="bioguide" in p)
    else:
        data, meta = member_source(p) if "bioguide" in p else insider_source(p)
    stamp = hashlib.sha1(data + json.dumps([rules.PIPELINE_VERSION, over.get("face"), over.get("eyes")]).encode()).hexdigest()
    if old and not force and old.get("stamp") == stamp:
        return {**old, **meta, "name": p["name"]}  # same photo: keep the files, refresh the credit
    img = load(data)
    face, eyes = (over["face"], over["eyes"]) if over.get("face") and over.get("eyes") else find_face(img)
    out = compose(cut_out(img), tuple(face), tuple(eyes))
    images.mkdir(parents=True, exist_ok=True)
    base = p["key"].replace(":", "-").lower()
    # The hash is in the name, so files can be cached for good.
    h = hashlib.sha1(out.tobytes()).hexdigest()[:8]
    names = {}
    for size, q in ((rules.CANVAS, 84), (rules.THUMB, 86)):
        im = out if size == rules.CANVAS else out.resize((size, size), Image.LANCZOS)
        names[size] = f"{base}-{h}-{size}.webp"
        im.save(images / names[size], "WEBP", quality=q, alpha_quality=92, method=6)
    return {"name": p["name"], "imagePath": f"/portraits/{names[rules.CANVAS]}", "width": rules.CANVAS, "height": rules.CANVAS,
            "thumbPath": f"/portraits/{names[rules.THUMB]}", "thumbWidth": rules.THUMB, "thumbHeight": rules.THUMB, **meta, "stamp": stamp}


# ---- Manifest ------------------------------------------------------------------------------------
def read_manifest() -> dict:
    return json.loads(MANIFEST.read_text("utf-8")) if MANIFEST.exists() else {"version": 1, "people": {}}


def write_manifest(people: dict) -> None:
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    body = ",\n".join(f"  {json.dumps(k)}: {json.dumps(people[k], ensure_ascii=False)}" for k in sorted(people))
    MANIFEST.write_text('{ "version": 1, "people": {\n' + body + ("\n" if body else "") + "} }\n", "utf-8")


def tidy(people: dict) -> None:
    """Files nothing points at go; an entry whose file is missing is an error."""
    want = {pathlib.PurePosixPath(e[k]).name for e in people.values() for k in ("imagePath", "thumbPath")}
    have = {f.name for f in IMAGES.glob("*.webp")}
    if want - have:
        sys.exit(f"missing image files: {sorted(want - have)[:5]}")
    for f in have - want:
        (IMAGES / f).unlink()


def summary(report: list[dict]) -> None:
    n = {s: sum(r["status"] == s for r in report) for s in ("made", "kept", "refused", "failed")}
    print(f"\nportraits: {n['made']} made, {n['kept']} unchanged, {n['refused']} without a portrait, {n['failed']} failed")
    for r in report:
        if r["status"] in ("refused", "failed"):
            print(f"- {r['key']} {r['name']}: {r['why']}")


def build(a) -> int:
    over = json.loads((HERE / "overrides.json").read_text("utf-8"))["people"]
    old = read_manifest()["people"]
    people = (members() if a.kind != "insiders" else []) + (insiders() if a.kind != "members" else [])
    if a.only:
        only = set(a.only.split(","))
        people = [p for p in people if p["key"] in only]
        if missing := only - {p["key"] for p in people}:
            sys.exit(f"not on the lists: {sorted(missing)}")
    if a.shard:
        i, n = map(int, a.shard.split("/"))
        people = people[i::n]
    images = pathlib.Path(a.out) / "images" if a.out else IMAGES
    done, report = {}, []
    for p in people:
        k = p["key"]
        try:
            done[k] = make(p, over.get(k, {}), old.get(k), images, a.force)
            status, why = ("kept" if done[k].get("stamp") == old.get(k, {}).get("stamp") and not a.force else "made"), ""
        except Refused as e:
            status, why = "refused", str(e)
        except Exception as e:  # a network fault or one odd file must not cost the other people
            status, why = "failed", f"{type(e).__name__}: {e}"
        report.append({"key": k, "name": p["name"], "status": status, "why": why})
        print(f"{status:8} {k} {p['name']}{': ' + why if why else ''}", flush=True)
    if a.out:
        out = pathlib.Path(a.out)
        out.mkdir(parents=True, exist_ok=True)
        (out / "part.json").write_text(json.dumps({"people": done, "report": report}, ensure_ascii=False), "utf-8")
        return 0
    apply(done, report)
    return 0


def apply(done: dict, report: list[dict]) -> None:
    people = {**read_manifest()["people"], **done}
    for r in report:
        if r["status"] == "refused":  # a failure keeps the portrait already there; a refusal takes it off
            people.pop(r["key"], None)
    if report and sum(r["status"] == "failed" for r in report) > max(5, len(report) * 0.2):
        summary(report)
        sys.exit("too many failures: nothing was changed")
    write_manifest(people)
    tidy(people)
    summary(report)


def merge(parts: list[str]) -> None:
    import shutil
    done, report = {}, []
    IMAGES.mkdir(parents=True, exist_ok=True)
    for d in map(pathlib.Path, parts):
        j = json.loads((d / "part.json").read_text("utf-8"))
        done |= j["people"]
        report += j["report"]
        for f in (d / "images").glob("*.webp"):
            shutil.copy(f, IMAGES / f.name)
    apply(done, report)


def sheet(path: str) -> None:
    """Every portrait on the site's light and dark grounds, to look for halos and wrong people."""
    from PIL import Image, ImageDraw
    people = sorted(read_manifest()["people"].items())
    w, h, cols = 300, 176, 6
    im = Image.new("RGB", (w * cols, h * max(1, -(-len(people) // cols))), "white")
    d = ImageDraw.Draw(im)
    for i, (k, e) in enumerate(people):
        x, y = i % cols * w, i // cols * h
        pic = Image.open(REPO / "web/public" / e["imagePath"].lstrip("/")).convert("RGBA").resize((146, 146), Image.LANCZOS)
        for j, ground in enumerate(("#F4F5F7", "#181C21")):
            tile = Image.new("RGBA", pic.size, ground)
            tile.alpha_composite(pic)
            im.paste(tile.convert("RGB"), (x + j * 147, y))
        d.text((x + 3, y + 150), f"{e['name']}  {k}"[:48], fill="#14171A")
    im.save(path)
    print(f"{len(people)} portraits in {path}")


def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] == "merge":
        merge(sys.argv[2:])
        return 0
    if len(sys.argv) > 1 and sys.argv[1] == "sheet":
        sheet(sys.argv[2])
        return 0
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--kind", choices=["all", "members", "insiders"], default="all")
    ap.add_argument("--only", help="manifest keys, comma-separated")
    ap.add_argument("--shard", help="i/n")
    ap.add_argument("--out", help="write a part here instead of into the repo")
    ap.add_argument("--force", action="store_true", help="make again even when the photo has not changed")
    return build(ap.parse_args())


if __name__ == "__main__":
    sys.exit(main())
