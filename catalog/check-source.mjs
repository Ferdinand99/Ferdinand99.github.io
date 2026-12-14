// Checks the catalog source before anything is built from it, and says whether a catalog that was
// signed by hand is waiting to be published.
//
//   node catalog/check-source.mjs [repository root]
//
// 1. The pre-signed pair catalog/manual/catalog.json and catalog.json.sig counts only when both
//    files are there. One without the other is a mistake and fails. The signature check says
//    nothing about time, so this script reads `expires_at` of the pair: an expired pair fails (it
//    would be published again every day and launchers would refuse it), and one that expires
//    within 7 days gives a warning.
// 2. Without that pair, every icon, screenshot and illustration of catalog/apps.json (of the apps,
//    the news sources and the news items) must be a file under site/ (the catalog points at
//    hedgerow.tools, so a missing file would be a broken image in the launcher), and every news
//    source must read a repository of the account of the apps. The pair is published as it is and
//    does not read apps.json, so recovery is not blocked by the source.
//
// Prints manual=true or manual=false, and appends the same line to $GITHUB_OUTPUT when it is set.
import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const HOST = "hedgerow.tools";
// The account whose releases a news source may read (the tool refuses any other too).
const OWNER = "Ferdinand99";

function isFile(path) {
  return existsSync(path) && statSync(path).isFile();
}

const WARN_DAYS = 7;
const DAY_MS = 24 * 3600 * 1000;

export function checkSource(root, now = new Date()) {
  const problems = [];
  const warnings = [];
  const manualDir = join(root, "catalog", "manual");
  const hasCatalog = isFile(join(manualDir, "catalog.json"));
  const hasSig = isFile(join(manualDir, "catalog.json.sig"));
  if (hasCatalog !== hasSig) {
    problems.push(
      "catalog/manual must hold both catalog.json and catalog.json.sig, or neither: " +
        (hasCatalog ? "the .sig is missing" : "catalog.json is missing"),
    );
    return { manual: false, problems, warnings };
  }
  if (hasCatalog && hasSig) {
    let expires;
    try {
      const pair = JSON.parse(readFileSync(join(manualDir, "catalog.json"), "utf8"));
      expires = new Date(pair.expires_at);
    } catch {
      expires = new Date(Number.NaN);
    }
    if (Number.isNaN(expires.getTime())) {
      problems.push("catalog/manual/catalog.json has no readable expires_at");
    } else if (expires <= now) {
      problems.push(
        `the catalog in catalog/manual expired at ${expires.toISOString()}; sign a new one, or remove the pair so that the catalog is built again`,
      );
    } else if (expires.getTime() - now.getTime() < WARN_DAYS * DAY_MS) {
      warnings.push(
        `the catalog in catalog/manual expires at ${expires.toISOString()}, in less than ${WARN_DAYS} days; sign a new one in time`,
      );
    }
    return { manual: true, problems, warnings };
  }

  const source = JSON.parse(readFileSync(join(root, "catalog", "apps.json"), "utf8"));
  const siteDir = resolve(root, "site");
  // Every address that must be a file under site/, with the thing it belongs to.
  const urls = [];
  const illustrationOf = (who, item) => {
    for (const side of ["light", "dark"]) {
      if (item?.illustration?.[side] !== undefined) {
        urls.push([who, item.illustration[side]]);
      }
    }
  };
  for (const app of source.apps ?? []) {
    // Match the launcher's display limits. Verify the SPDX value against the release separately.
    if (Object.hasOwn(app, "license_id") &&
        (typeof app.license_id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9.+-]{0,63}$/.test(app.license_id))) {
      problems.push(`${app.id}: license_id must be a single license identifier (up to 64 characters)`);
    }
    if (Object.hasOwn(app, "download_bytes")) {
      problems.push(`${app.id}: download_bytes is measured by the catalog builder`);
    }
    const platforms = app.platforms ?? {};
    if (Object.hasOwn(platforms, "download_bytes")) {
      problems.push(`${app.id}: platforms.download_bytes is measured by the catalog builder`);
    }
    for (const [platform, target] of Object.entries(platforms)) {
      if (Object.hasOwn(target ?? {}, "download_bytes")) {
        problems.push(`${app.id}: ${platform} download_bytes is measured by the catalog builder`);
      }
    }
    urls.push([app.id, app.icon_url]);
    for (const shot of app.screenshots ?? []) {
      urls.push([app.id, shot.url]);
    }
    illustrationOf(app.id, app);
  }
  for (const item of source.news ?? []) {
    illustrationOf(`news ${item.id}`, item);
  }
  for (const news of source.news_sources ?? []) {
    illustrationOf(`news source ${news.id}`, news);
    const repo = String(news.repo ?? "");
    const name = repo.slice(OWNER.length + 1);
    if (!repo.startsWith(`${OWNER}/`) || name === "" || name.includes("/")) {
      problems.push(`news source ${news.id}: repo ${JSON.stringify(repo)} is not ${OWNER}/<repository>`);
    }
  }
  for (const [who, text] of urls) {
    let url;
    try {
      url = new URL(text);
    } catch {
      problems.push(`${who}: not a URL: ${text}`);
      continue;
    }
    if (url.protocol !== "https:" || url.hostname !== HOST) {
      problems.push(`${who}: ${text} is not an https address on ${HOST}`);
      continue;
    }
    const file = resolve(siteDir, decodeURIComponent(url.pathname).replace(/^\/+/, ""));
    if (!file.startsWith(siteDir + sep)) {
      problems.push(`${who}: ${text} points outside site/`);
    } else if (!isFile(file)) {
      problems.push(`${who}: ${text} has no file at site${url.pathname}`);
    }
  }
  return { manual: false, problems, warnings };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { manual, problems, warnings } = checkSource(resolve(process.argv[2] ?? "."));
  for (const w of warnings) {
    console.error(`::warning::${w}`);
  }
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
