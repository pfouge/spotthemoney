"""python3 scripts/portraits/test_rules.py"""
import json
import pathlib
import unittest

import rules as r

HERE = pathlib.Path(__file__).parent


class Licenses(unittest.TestCase):
    def test_allowed(self):
        for code, want in [("cc-by-2.0", "by"), ("cc-by-sa-4.0", "by-sa"), ("cc-by-sa-3.0-de", "by-sa"), ("cc0", "cc0"),
                           ("pd", "pd"), ("pd-usgov", "pd"), ("CC BY-SA 4.0", "by-sa"), ("CC BY 3.0", "by")]:
            self.assertEqual(r.license_kind(code), want, code)
        self.assertEqual(r.license_kind(None, "Public domain"), "pd")

    def test_refused(self):
        for code in ["cc-by-nc-2.0", "cc-by-nd-4.0", "cc-by-nc-sa-3.0", "gfdl", "attribution", "fair use", "", None, "cc-by"]:
            self.assertIsNone(r.license_kind(code), code)
        self.assertIsNone(r.license_kind("cc-by-nc-2.0", "Public domain"))

    def test_credit(self):
        t, need = r.attribution("Jane Roe", "CC BY-SA 4.0", "by-sa", "Wikimedia Commons")
        self.assertTrue(need)
        self.assertEqual(t, "Photo: Jane Roe, CC BY-SA 4.0 via Wikimedia Commons. Background removed and cropped. This version is under the same license.")
        self.assertFalse(r.attribution("GPO", "Public domain", "pd", "x")[1])
        self.assertEqual(r.plain('<a href="x">Jane&nbsp;Roe</a>\n<b>&amp; Co</b>'), "Jane Roe & Co")


class Identity(unittest.TestCase):
    def test_exactly_one(self):
        a = {"qid": "Q1", "names": ["Brian Armstrong"], "human": True}
        self.assertEqual(r.pick_person("Brian Armstrong", [a, a])[0]["qid"], "Q1")
        self.assertIsNone(r.pick_person("Brian Armstrong", [a, {**a, "qid": "Q2"}])[0])
        self.assertIsNone(r.pick_person("Brian Armstrong", [{**a, "names": ["Brian J. Armstrong"]}])[0])
        self.assertIsNone(r.pick_person("Brian Armstrong", [{**a, "human": False}])[0])
        self.assertIsNotNone(r.pick_person("Jose Nunez", [{**a, "names": ["José Núñez"]}])[0])


class Crop(unittest.TestCase):
    face, eyes, top = (260, 200, 160, 200), (340, 280), 150
    both = {"left": True, "right": True, "bottom": True}

    def crop(self, size, touches, **k):
        return r.crop_box(size, k.get("face", self.face), k.get("eyes", self.eyes), touches, k.get("top", self.top))[0]

    def inside(self, box, size):
        self.assertGreaterEqual(box[0], -0.001)
        self.assertLessEqual(box[2], size[0] + 0.001)
        self.assertLessEqual(box[3], size[1] + 0.001)

    def test_plain(self):
        box = self.crop((680, 850), {})
        side = box[2] - box[0]
        self.assertAlmostEqual(side, 500)
        self.assertAlmostEqual((self.eyes[1] - box[1]) / side, r.EYE_Y)
        self.assertAlmostEqual((box[0] + box[2]) / 2, 340)
        self.assertLessEqual(box[3], 850)

    def test_shoulders_cut_on_both_sides(self):
        # What official portraits look like: narrow, face large and off centre (refused before version 2).
        size = (400, 500)
        box = self.crop(size, self.both, face=(95, 110, 160, 215), eyes=(172, 195), top=55)
        self.inside(box, size)
        self.assertGreater(box[2] - box[0], 380)

    def test_large_head_keeps_its_hair(self):
        size = (400, 500)
        box = self.crop(size, self.both, face=(80, 90, 210, 270), eyes=(200, 200), top=25)
        self.inside(box, size)
        self.assertLess(box[1], 25)

    def test_very_large_head(self):
        # face 0.62 of the photo's width, tall hair: refused before 2026-12-26
        size = (400, 500)
        box = self.crop(size, self.both, face=(105, 150, 185, 248), eyes=(200, 250), top=30)
        self.inside(box, size)
        self.assertLess(box[1], 30)
        self.assertGreater(box[3], 150 + 248)

    def test_too_large_is_shrunk(self):
        # hair to chin is wider than the photo: shown smaller, whole, with the bottom still inside the photo
        args = ((400, 500), (45, 90, 300, 350), (200, 230), self.both, 30)
        box, why = r.crop_box(*args)
        self.assertEqual(why, "shrunk")
        side = box[2] - box[0]
        self.assertGreater(side, 400)
        self.assertLess(box[1], 30)
        self.assertGreater(box[3], 420)
        self.assertLessEqual(box[3], 500)
        self.assertLessEqual(box[0], 0)
        self.assertGreaterEqual(box[2], 400)

    def test_many_shapes_never_show_a_cut(self):
        n = 0
        for fh in range(120, 330, 15):
            for ex in range(130, 271, 10):
                for up in range(0, 90, 15):
                    eyes, face = (ex, 60 + up + 0.4 * fh), (ex - fh * .37, 60 + up, fh * .74, fh)
                    box, why = r.crop_box((400, 500), face, eyes, self.both, 60 + up - fh * .15)
                    if box and why != "shrunk":
                        n += 1
                        self.inside(box, (400, 500))
                        self.assertLessEqual(box[1], 60 + up - fh * .15)
                        self.assertTrue(.399 <= (ex - box[0]) / (box[2] - box[0]) <= .601)
        self.assertGreater(n, 900)

    def test_refusals(self):
        self.assertIsNone(self.crop((680, 850), {"top": True}))
        self.assertIsNone(self.crop((680, 380), self.both))
        self.assertIsNone(self.crop((90, 110), {}, face=(30, 20, 20, 26), eyes=(40, 30), top=14))


class Config(unittest.TestCase):
    def test_insiders(self):
        rows = json.loads((HERE / "insiders.json").read_text())["people"]
        self.assertEqual(len({x["cik"] for x in rows}), len(rows))
        for x in rows:
            self.assertRegex(x["cik"], r"^\d{10}$")
            self.assertTrue(x["companyCiks"] and all(len(c) == 10 and c.isdigit() for c in x["companyCiks"]), x)
            self.assertNotRegex(x["name"].lower(), r"\b(inc|llc|lp|trust|fund|holdings|foundation|corp)\b")


if __name__ == "__main__":
    unittest.main()
