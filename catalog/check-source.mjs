// Checks the catalog source before anything is built from it, and says whether a catalog that was
// signed by hand is waiting to be published.
//
//   node catalog/check-source.mjs [repository root]
//
// 1. The pre-signed pair catalog/manual/catalog.json and catalog.json.sig counts only when both
//    files are there. One without the other is a mistake and fails.
// 2. Without that pair, every icon and screenshot of catalog/apps.json must be a file under site/
//    (the catalog points at hedgerow.tools, so a missing file would be a broken image in the
//    launcher). The pair is published as it is and does not read apps.json, so recovery is not
//    blocked by the source.
//
// Prints manual=true or manual=false, and appends the same line to $GITHUB_OUTPUT when it is set.
import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const HOST = "hedgerow.tools";

function isFile(path) {
  return existsSync(path) && statSync(path).isFile();
}

export function checkSource(root) {
  const problems = [];
  const manualDir = join(root, "catalog", "manual");
  const hasCatalog = isFile(join(manualDir, "catalog.json"));
  const hasSig = isFile(join(manualDir, "catalog.json.sig"));
  if (hasCatalog !== hasSig) {
    problems.push(
      "catalog/manual must hold both catalog.json and catalog.json.sig, or neither: " +
        (hasCatalog ? "the .sig is missing" : "catalog.json is missing"),
    );
    return { manual: false, problems };
  }
  if (hasCatalog && hasSig) {
    return { manual: true, problems };
  }

  const source = JSON.parse(readFileSync(join(root, "catalog", "apps.json"), "utf8"));
  const siteDir = resolve(root, "site");
  for (const app of source.apps ?? []) {
    const urls = [app.icon_url, ...(app.screenshots ?? []).map((s) => s.url)];
    for (const text of urls) {
      let url;
      try {
        url = new URL(text);
      } catch {
        problems.push(`${app.id}: not a URL: ${text}`);
        continue;
      }
      if (url.protocol !== "https:" || url.hostname !== HOST) {
        problems.push(`${app.id}: ${text} is not an https address on ${HOST}`);
        continue;
      }
      const file = resolve(siteDir, decodeURIComponent(url.pathname).replace(/^\/+/, ""));
      if (!file.startsWith(siteDir + sep)) {
        problems.push(`${app.id}: ${text} points outside site/`);
      } else if (!isFile(file)) {
        problems.push(`${app.id}: ${text} has no file at site${url.pathname}`);
      }
    }
  }
  return { manual: false, problems };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { manual, problems } = checkSource(resolve(process.argv[2] ?? "."));
  for (const p of problems) {
    console.error(`::error::${p}`);
  }
  if (problems.length > 0) {
    process.exit(1);
  }
  console.log(`manual=${manual}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `manual=${manual}\n`);
  }
}
