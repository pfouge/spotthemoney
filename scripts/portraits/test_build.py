"""python scripts/portraits/test_build.py  (needs requirements.txt; no network, no model download)

A drawn figure on a blue ground stands in for a photo, and its own shape for the model's answer, so
matting, crop, export, manifest and merge run for real without anyone's photograph."""
import io
import json
import pathlib
import tempfile
import unittest

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import build
import rules

W, H = 819, 1024
FACE, EYES = (310.0, 230.0, 200.0, 260.0), (410.0, 340.0)
BG = (20, 60, 200)


def figure(cut_left=False):
    dx = -230 if cut_left else 0
    mask = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(mask)
    d.ellipse((290 + dx, 170, 530 + dx, 510), fill=255)
    d.rectangle((350 + dx, 480, 470 + dx, 640), fill=255)
    d.ellipse((90 + dx, 590, 730 + dx, 1500), fill=255)
    soft = mask.filter(ImageFilter.GaussianBlur(2))
    fg = Image.new("RGB", (W, H), (200, 150, 120))
    ImageDraw.Draw(fg).rectangle((0, 590, W, H), fill=(60, 60, 66))
    img = Image.composite(fg, Image.new("RGB", (W, H), BG), soft)
    return img, mask


class Session:
    """Answers with the drawn shape, a little too large and with a stray blob, as a model might."""
    def __init__(self, mask):
        self.mask = mask

    def predict(self, img, *a, **k):
        m = self.mask.filter(ImageFilter.MaxFilter(5))
        ImageDraw.Draw(m).ellipse((20, 20, 70, 70), fill=255)
        return [m.resize(img.size)]


def jpg(img):
    b = io.BytesIO()
    img.save(b, "JPEG", quality=95)
    return b.getvalue()


class Imaging(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        img, mask = figure()
        cls.cut = build.cut_out(img, Session(mask))
        cls.out = build.compose(cls.cut, FACE, EYES)

    def test_cutout(self):
        a = np.asarray(self.cut)
        self.assertEqual(int(a[45, 45, 3]), 0, "the stray blob is gone")
        self.assertEqual(int(a[340, 410, 3]), 255)
        self.assertEqual(int(a[100, 700, 3]), 0)

    def test_no_halo(self):
        a = np.asarray(self.out).astype(int)
        edge = (a[:, :, 3] > 40) & (a[:, :, 3] < 215)
        self.assertGreater(edge.sum(), 100)
        blue = (a[:, :, 2] - a[:, :, 0])[edge]
        self.assertLess(np.percentile(blue, 95), 40, "soft edge pixels must not carry the blue ground")

    def test_frame(self):
        self.assertEqual(self.out.size, (400, 400))
        a = np.asarray(self.out)[:, :, 3]
        self.assertEqual(int(a[0].max()), 0)
        self.assertGreater((a[-1] > 200).mean(), 0.35)
        rows = np.where((a > 127).any(axis=1))[0]
        self.assertGreater(rows[0], 8)

    def test_side_cut_by_the_photo_never_shows(self):
        img, mask = figure(cut_left=True)
        cut = build.cut_out(img, Session(mask))
        try:
            a = np.asarray(build.compose(cut, (80.0, 230.0, 200.0, 260.0), (180.0, 340.0)))[:, :, 3]
            self.assertGreater(int(a[-1, 0]), 200, "the figure runs to the frame's edge, no straight cut inside it")
        except build.Refused:
            pass

    def test_shrunk_has_no_straight_sides(self):
        img, mask = figure()
        w, h = 460, 620
        at = (180, 160, 180 + w, 160 + h)
        img, mask = img.crop(at), mask.crop(at)
        cut = build.cut_out(img, Session(mask))
        out = np.asarray(build.compose(cut, (70.0, 40.0, 320.0, 440.0), (230.0, 200.0)))[:, :, 3] > 127
        left = [int(np.argmax(r)) for r in out if r.any()][-60:]
        self.assertGreater(min(left), 5, "the figure is smaller than the frame")
        self.assertGreater(len(set(left)), 15, "the shoulder is a curve, not a vertical cut")

    def test_no_face(self):
        with self.assertRaises(build.Refused):
            build.find_face(Image.new("RGB", (400, 500), BG))


class Runs(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.TemporaryDirectory()
        t = pathlib.Path(self.t.name)
        build.IMAGES, build.MANIFEST, build.REPO = t / "web/public/portraits", t / "portraits.json", t
        img, mask = figure()
        build._session = Session(mask)
        self.n = 0
        meta = {"sourceUrl": "https://x.example/a", "author": "A", "license": "CC BY 4.0", "licenseUrl": "https://x.example/l", "via": "Wikimedia Commons",
                "attributionText": "Photo: A", "attributionRequired": True}
        build.insider_source = lambda p: (jpg(img), meta)
        self.over = {"face": FACE, "eyes": EYES}

    def tearDown(self):
        build._session = None
        self.t.cleanup()

    def size(self, f):
        with Image.open(f) as im:
            return im.size

    def test_make_keep_merge_refuse(self):
        p = {"key": "cik:0000000001", "cik": "0000000001", "name": "Drawn Figure"}
        part = pathlib.Path(self.t.name) / "part"
        e = build.make(p, self.over, None, part / "images", False)
        self.assertEqual((e["width"], e["thumbWidth"]), (400, 96))
        self.assertRegex(e["imagePath"], r"^/portraits/cik-0000000001-[0-9a-f]{8}-400\.webp$")
        (part / "part.json").write_text(json.dumps({"people": {p["key"]: e}, "report": [{"key": p["key"], "name": p["name"], "status": "made", "why": ""}]}))
        build.merge([str(part)])
        files = sorted(build.IMAGES.glob("*"))
        self.assertEqual(len(files), 2)
        self.assertEqual([self.size(f) for f in files], [(400, 400), (96, 96)])
        with Image.open(files[0]) as im:
            self.assertEqual(im.mode, "RGBA")
        self.assertLess(files[0].stat().st_size, 60_000)
        again = build.make(p, self.over, build.read_manifest()["people"][p["key"]], build.IMAGES, False)
        self.assertEqual(again["imagePath"], e["imagePath"])
        build.sheet(str(pathlib.Path(self.t.name) / "s.png"))
        with self.assertRaises(build.Refused):
            build.make(p, {"skip": "wrong person"}, None, build.IMAGES, False)
        build.apply({}, [{"key": p["key"], "name": "x", "status": "failed", "why": "offline"}])
        self.assertIn(p["key"], build.read_manifest()["people"], "a failure keeps the portrait")
        build.apply({}, [{"key": p["key"], "name": "x", "status": "refused", "why": "no"}])
        self.assertEqual(build.read_manifest()["people"], {})
        self.assertEqual(list(build.IMAGES.glob("*")), [])


class Commons(unittest.TestCase):
    def answer(self, **m):
        class R:
            content = b"bytes"
            def json(s):
                return {"query": {"pages": [{"imageinfo": [{"url": "u", "descriptionurl": "https://commons.wikimedia.org/wiki/File:X.jpg",
                        "extmetadata": {k: {"value": v} for k, v in m.items()}}]}]}}
        old, build.get = build.get, lambda *a, **k: R()
        self.addCleanup(setattr, build, "get", old)

    def test_ok(self):
        self.answer(License="cc-by-sa-4.0", LicenseShortName="CC BY-SA 4.0", Artist="<a>Jane Roe</a>", LicenseUrl="https://l")
        _, m = build.commons_file("X.jpg")
        self.assertEqual((m["author"], m["license"], m["attributionRequired"]), ("Jane Roe", "CC BY-SA 4.0", True))

    def test_refused(self):
        self.answer(License="cc-by-nc-2.0", LicenseShortName="CC BY-NC 2.0", Artist="Jane")
        self.assertRaises(build.Refused, build.commons_file, "X.jpg")
        self.answer(License="cc-by-4.0", LicenseShortName="CC BY 4.0")
        self.assertRaises(build.Refused, build.commons_file, "X.jpg")
        self.answer(License="cc-by-4.0", LicenseShortName="CC BY 4.0", Artist="Jane")
        self.assertRaises(build.Refused, build.commons_file, "X.jpg", True)


if __name__ == "__main__":
    unittest.main()
