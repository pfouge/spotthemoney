// The JSON-LD of /downloads/ (web/src/pages/downloads/index.astro): a DataCatalog with one Dataset
// per site-wide CSV file. Google checks each Dataset node on its own: name and a description of 50
// to 5,000 characters are required, url, creator and license recommended (Search Console, 2026-11:
// 17 descriptions too short). Every node carries all five. The url is the page section that lists
// the file. Pure, so scripts/dataset-jsonld.test.ts checks exactly what the page emits.
import { SITE_URL, SITE_NAME, PUBLISHER, DATASET_LICENSE } from "./seo";
import type { DownloadFile } from "./downloads";

export function downloadsLd(opts: { files: Pick<DownloadFile, "path" | "group" | "title" | "about" | "updated">[]; description: string; updated: string }) {
  return {
    "@context": "https://schema.org", "@type": "DataCatalog", "@id": `${SITE_URL}/downloads/#catalog`, name: `${SITE_NAME} CSV downloads`, url: `${SITE_URL}/downloads/`, description: opts.description,
    isAccessibleForFree: true, license: DATASET_LICENSE, publisher: PUBLISHER, dateModified: opts.updated,
    dataset: opts.files.map((f) => ({
      "@type": "Dataset", name: f.title, description: f.about, url: `${SITE_URL}/downloads/#${f.group}`, license: DATASET_LICENSE, isAccessibleForFree: true, creator: PUBLISHER,
      ...(f.updated ? { dateModified: f.updated } : {}),
      distribution: { "@type": "DataDownload", encodingFormat: "text/csv", contentUrl: `${SITE_URL}${f.path}` },
    })),
  };
}
