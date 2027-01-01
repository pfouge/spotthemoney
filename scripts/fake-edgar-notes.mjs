// A small fake of the SEC's full-submission files, for testing the sec_form4_notes source offline.
// Used only through SEC_EDGAR_BASE; never part of a workflow.
//
//   node scripts/fake-edgar-notes.mjs <port>
//
// /Archives/edgar/data/<cik>/<accession>.txt answers a submission whose ownership XML has two
// purchases (notes F1 and F2) and one derivative exercise row. An accession ending in 2 answers 404.
// Env: FAKE_FAIL_500=1 (every submission answers 500), FAKE_SLOW_MS (delay before every answer).
// GET /__stats returns the request counts per path.

import http from "node:http";
import { pathToFileURL } from "node:url";

const txn = (code, shares, price, note, extra = "") => `
      <transactionDate><value>2026-12-01</value></transactionDate>
      <transactionCoding><transactionFormType>4</transactionFormType><transactionCode>${code}</transactionCode></transactionCoding>
      <transactionAmounts>
        <transactionShares><value>${shares}</value></transactionShares>
        <transactionPricePerShare><value>${price}</value><footnoteId id="${note}"/></transactionPricePerShare>
      </transactionAmounts>${extra}`;

export function fakeNotesXml() {
  return `<?xml version="1.0"?>
<ownershipDocument>
  <documentType>4</documentType>
  <issuer><issuerCik>0000000001</issuerCik><issuerName>FAKE CO</issuerName><issuerTradingSymbol>FAKE</issuerTradingSymbol></issuer>
  <reportingOwner><reportingOwnerId><rptOwnerCik>0000000002</rptOwnerCik><rptOwnerName>Fake Owner</rptOwnerName></reportingOwnerId></reportingOwner>
  <nonDerivativeTable>
    <nonDerivativeTransaction>${txn("P", 1000, 10, "F1")}
    </nonDerivativeTransaction>
    <nonDerivativeTransaction>${txn("P", 250, 8.5, "F2")}
    </nonDerivativeTransaction>
  </nonDerivativeTable>
  <derivativeTable>
    <derivativeTransaction>${txn("M", 250, 0, "F2", `
      <conversionOrExercisePrice><value>8.5</value></conversionOrExercisePrice>
      <underlyingSecurity><underlyingSecurityShares><value>250</value></underlyingSecurityShares></underlyingSecurity>`)}
    </derivativeTransaction>
  </derivativeTable>
  <footnotes>
    <footnote id="F1">Bought on the open market.</footnote>
    <footnote id="F2">Shares acquired upon exercise of a stock option.</footnote>
  </footnotes>
</ownershipDocument>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] ?? 4391);
  const counts = {};
  http
    .createServer((req, res) => {
      const path = req.url.split("?")[0];
      if (path === "/__stats") { res.end(JSON.stringify(counts)); return; }
      counts[path] = (counts[path] ?? 0) + 1;
      setTimeout(() => {
        const m = /^\/Archives\/edgar\/data\/\d+\/([\d-]+)\.txt$/.exec(path);
        if (process.env.FAKE_FAIL_500 === "1") { res.writeHead(500).end("fail"); return; }
        if (!m || m[1].endsWith("2")) { res.writeHead(404).end("not found"); return; }
        res.writeHead(200, { "content-type": "text/plain" });
        res.end(`<SEC-DOCUMENT>${m[1]}.txt\n<DOCUMENT>\n<TYPE>4\n<TEXT>\n<XML>\n${fakeNotesXml()}\n</XML>\n</TEXT>\n</DOCUMENT>\n</SEC-DOCUMENT>\n`);
      }, Number(process.env.FAKE_SLOW_MS ?? 0));
    })
    .listen(port, "127.0.0.1", () => console.log(`fake SEC on ${port}`));
}
