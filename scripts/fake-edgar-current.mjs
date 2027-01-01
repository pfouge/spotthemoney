// A fake of EDGAR's "latest filings" Atom feed and submission texts, for testing the
// sec_form4_current source offline (through SEC_EDGAR_BASE only; never part of a workflow).
// The layout is the one the source expects, written from memory: it proves the code, not the SEC.
//
//   node scripts/fake-edgar-current.mjs <port> [ok|noshape|down]
//
// ok       page 1: NVIDIA (tracked in scripts/seed-local.sql, two filer entries), ACME (new
//          company), one 4/A, one filing whose folder is not served yet (404) and
//          0001321655-26-000306, which the seed already stores. Later pages are empty.
// noshape  a feed whose entries use other element names
// down     every request answers 500
import http from "node:http";
import { pathToFileURL } from "node:url";

export const ACC = {
  nvda: "0009900002-27-000001", acme: "0009900002-27-000002", amend: "0009900002-27-000003",
  unserved: "0009900002-27-000004", stored: "0001321655-26-000306",
};

const xml = ({ issuerCik, issuerName, symbol, ownerCik, ownerName }) => `<?xml version="1.0"?>
<ownershipDocument><documentType>4</documentType>
<issuer><issuerCik>${issuerCik}</issuerCik><issuerName>${issuerName}</issuerName><issuerTradingSymbol>${symbol}</issuerTradingSymbol></issuer>
<reportingOwner><reportingOwnerId><rptOwnerCik>${ownerCik}</rptOwnerCik><rptOwnerName>${ownerName}</rptOwnerName></reportingOwnerId>
<reportingOwnerRelationship><isOfficer>1</isOfficer><officerTitle>CEO</officerTitle></reportingOwnerRelationship></reportingOwner>
<nonDerivativeTable><nonDerivativeTransaction>
<transactionDate><value>2026-12-30</value></transactionDate>
<transactionCoding><transactionCode>P</transactionCode></transactionCoding>
<transactionAmounts><transactionShares><value>100</value></transactionShares><transactionPricePerShare><value>10</value></transactionPricePerShare></transactionAmounts>
</nonDerivativeTransaction></nonDerivativeTable></ownershipDocument>`;

const DOCS = {
  [ACC.nvda]: { issuerCik: "0001045810", issuerName: "NVIDIA CORP", symbol: "NVDA", ownerCik: "0009200001", ownerName: "India Ida" },
  [ACC.acme]: { issuerCik: "0009100001", issuerName: "ACME ROBOTICS INC", symbol: "ACMR", ownerCik: "0009200002", ownerName: "Juliet Jo" },
};

const entry = (form, acc, cik, role) => `<entry>
<title>${form} - FAKE FILER (${String(cik).padStart(10, "0")}) (${role})</title>
<link rel="alternate" type="text/html" href="https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, "")}/${acc}-index.htm"/>
<updated>2026-12-31T16:05:09-05:00</updated>
<category scheme="https://www.sec.gov/" label="form type" term="${form}"/>
<id>urn:tag:sec.gov,2008:accession-number=${acc}</id>
</entry>
`;
const feed = (entries) => `<?xml version="1.0" encoding="ISO-8859-1" ?>\n<feed xmlns="http://www.w3.org/2005/Atom">\n<title>Latest Filings</title>\n${entries.join("")}</feed>\n`;

export function startFake(port, mode = "ok") {
  const counts = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    counts.set(url.pathname, (counts.get(url.pathname) ?? 0) + 1);
    const send = (code, body, type = "text/plain") => { res.statusCode = code; res.setHeader("content-type", type); res.end(body); };
    if (mode === "down") return send(500, "server error");
    if (url.pathname === "/cgi-bin/browse-edgar") {
      if (mode === "noshape") return send(200, feed(["<entry><headline>new layout</headline><when>now</when></entry>"]), "application/atom+xml");
      const first = !url.searchParams.get("start");
      return send(200, feed(first ? [
        entry("4", ACC.nvda, 1045810, "Issuer"), entry("4", ACC.nvda, 9200001, "Reporting"),
        entry("4", ACC.acme, 9100001, "Issuer"), entry("4/A", ACC.amend, 9100001, "Issuer"),
        entry("4", ACC.unserved, 9100001, "Issuer"), entry("4", ACC.stored, 1321655, "Issuer"),
      ] : []), "application/atom+xml");
    }
    const m = /^\/Archives\/edgar\/data\/\d+\/(\d{10}-\d{2}-\d{6})\.txt$/.exec(url.pathname);
    if (m && DOCS[m[1]]) {
      return send(200, `<SEC-DOCUMENT>${m[1]}.txt : 20261231\n<SEC-HEADER>ACCESSION NUMBER:\t\t${m[1]}\nCONFORMED SUBMISSION TYPE:\t4\nFILED AS OF DATE:\t\t20261231\n</SEC-HEADER>\n<DOCUMENT>\n<TYPE>4\n<TEXT>\n<XML>\n${xml(DOCS[m[1]])}\n</XML>\n</TEXT>\n</DOCUMENT>\n</SEC-DOCUMENT>\n`);
    }
    return send(404, "not found");
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, counts })));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const port = Number(process.argv[2] ?? 4372);
  await startFake(port, process.argv[3] ?? "ok");
  console.log(`fake EDGAR latest filings on http://127.0.0.1:${port}`);
}
