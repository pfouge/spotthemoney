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
    face, eyes = (260, 200, 160, 200), (340, 280)

    def test_plain(self):
        box, _ = r.crop_box((680, 850), self.face, self.eyes, {})
        side = box[2] - box[0]
        self.assertAlmostEqual(side, 500)
        self.assertAlmostEqual((self.eyes[1] - box[1]) / side, r.EYE_Y)
        self.assertAlmostEqual((box[0] + box[2]) / 2, 340)
        self.assertLessEqual(box[3], 850)

    def test_cut_edges_stay_outside(self):
        box, _ = r.crop_box((620, 520), self.face, self.eyes, {"left": True, "right": True, "bottom": True})
        self.assertGreaterEqual(box[0], 0)
        self.assertLessEqual(box[2], 620)
        self.assertLessEqual(box[3], 520.0001)

    def test_refusals(self):
        self.assertIsNone(r.crop_box((680, 850), self.face, self.eyes, {"top": True})[0])
        self.assertIsNone(r.crop_box((680, 420), self.face, self.eyes, {})[0])
        self.assertIsNone(r.crop_box((90, 110), (30, 20, 30, 40), (45, 36), {})[0])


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
