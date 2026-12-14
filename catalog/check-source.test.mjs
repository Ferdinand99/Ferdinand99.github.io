import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkSource } from "./check-source.mjs";

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "catalog-source-"));
  for (const [name, text] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return root;
}

const app = (icon, shots = []) =>
  JSON.stringify({
    apps: [{ id: "x", icon_url: icon, screenshots: shots.map((url) => ({ url })) }],
  });

function assertPublishedAppLicenses(root, now) {
  const { manual, problems } = checkSource(root, now);
  assert.deepEqual(problems, []);
  // The workflow verifies a manual pair's signature without requiring the source catalog.
  if (manual) return;

  const { apps } = JSON.parse(readFileSync(join(root, "catalog/apps.json"), "utf8"));
  // package.json and Cargo manifests at Nimble Newt v0.5.0 and Patient Partridge v0.3.0.
  for (const id of ["nimble-newt", "patient-partridge"]) {
    const entry = apps.find((item) => item.id === id);
    assert.equal(entry?.license_id, "AGPL-3.0-only", id);
    assert.equal(entry.license, "free", id);
  }
}

test("published apps keep their verified SPDX identifiers and free access in automatic mode", () => {
  assertPublishedAppLicenses(fileURLToPath(new URL("../", import.meta.url)));
});

test("automatic mode rejects an incorrect identifier in the published app check", () => {
  const root = repo({
    "catalog/apps.json": JSON.stringify({
      apps: ["nimble-newt", "patient-partridge"].map((id) => ({
        id,
        icon_url: "https://hedgerow.tools/x.png",
        license: "free",
        license_id: id === "nimble-newt" ? "AGPL-3.0-only" : "MIT",
      })),
    }),
    "site/x.png": "png",
  });
  try {
    assert.throws(() => assertPublishedAppLicenses(root), {
      actual: "MIT",
      expected: "AGPL-3.0-only",
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("optional license identifiers fit the launcher and sizes come only from the builder", () => {
  const root = repo({ "catalog/apps.json": "{}", "site/x.png": "png" });
  const check = (fields) => {
    const entry = { id: "x", icon_url: "https://hedgerow.tools/x.png", ...fields };
    writeFileSync(join(root, "catalog/apps.json"), JSON.stringify({ apps: [entry] }));
    return checkSource(root).problems;
  };
  try {
    for (const license_id of [undefined, "AGPL-3.0-only", "MIT", "a".repeat(64)]) {
      assert.deepEqual(check({ license_id }), []);
    }
    for (const license_id of [
      null, 7, ["MIT"], "", " MIT", "MIT OR ISC", "-MIT", "MÍT", "a".repeat(65),
    ]) {
      assert.match(check({ license_id })[0], /x: license_id/);
    }
    assert.match(check({ download_bytes: 0 })[0], /x: download_bytes/);
    for (const download_bytes of [null, 0, 1024]) {
      assert.match(check({ platforms: { download_bytes } })[0], /x: platforms\.download_bytes/);
    }
    for (const platform of ["windows_x86_64", "darwin_universal"]) {
      for (const download_bytes of [null, 0, 1024]) {
        const platforms = { [platform]: { download_bytes } };
        assert.match(check({ platforms })[0], new RegExp(platform + " download_bytes"));
      }
    }
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("a source whose files all exist passes", () => {
  const root = repo({
    "catalog/apps.json": app("https://hedgerow.tools/assets/apps/x.svg", [
      "https://hedgerow.tools/assets/apps/screens/x/light.png",
    ]),
    "site/assets/apps/x.svg": "<svg/>",
    "site/assets/apps/screens/x/light.png": "png",
  });
  try {
    assert.deepEqual(checkSource(root), { manual: false, problems: [], warnings: [] });
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("a missing icon or screenshot is reported", () => {
  const root = repo({
    "catalog/apps.json": app("https://hedgerow.tools/assets/apps/x.svg", [
      "https://hedgerow.tools/assets/apps/screens/x/dark.png",
    ]),
    "site/assets/apps/x.svg": "<svg/>",
  });
  try {
    const { problems } = checkSource(root);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /dark\.png/);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("another host and a path that leaves site/ are reported", () => {
  const root = repo({
    "catalog/apps.json": app("https://example.com/x.svg", [
      "https://hedgerow.tools/%2e%2e/README.md",
    ]),
    "README.md": "x",
  });
  try {
    assert.equal(checkSource(root).problems.length, 2);
  } finally {
    rmSync(root, { recursive: true });
  }
});

const art = (extra) =>
  JSON.stringify({
    apps: [
      {
        id: "x",
        icon_url: "https://hedgerow.tools/assets/apps/x.svg",
        illustration: {
          light: "https://hedgerow.tools/assets/apps/x-illustration-light.png",
          dark: "https://hedgerow.tools/assets/apps/x-illustration-dark.png",
        },
      },
    ],
    ...extra,
  });

const SITE = { "site/assets/apps/x.svg": "<svg/>" };

test("illustrations of apps, news items and news sources must be files under site/", () => {
  const root = repo({
    "catalog/apps.json": art({
      news: [
        {
          id: "n",
          illustration: {
            light: "https://hedgerow.tools/assets/apps/n-light.png",
            dark: "https://hedgerow.tools/assets/apps/n-light.png",
          },
        },
      ],
      news_sources: [
        {
          id: "s",
          repo: "Ferdinand99/S",
          illustration: {
            light: "https://hedgerow.tools/assets/apps/s-light.png",
            dark: "https://hedgerow.tools/assets/apps/s-light.png",
          },
        },
      ],
    }),
    ...SITE,
  });
  try {
    const { problems } = checkSource(root);
    // Two for the app (light and dark), two for the item and two for the source (the same file
    // twice each).
    assert.equal(problems.length, 6);
    assert.ok(problems.some((p) => p.startsWith("x:") && /x-illustration-dark\.png/.test(p)));
    assert.ok(problems.some((p) => p.startsWith("news n:") && /n-light\.png/.test(p)));
    assert.ok(problems.some((p) => p.startsWith("news source s:") && /s-light\.png/.test(p)));
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("illustrations that exist pass", () => {
  const root = repo({
    "catalog/apps.json": art({
      news_sources: [
        {
          id: "s",
          repo: "Ferdinand99/Some-App",
          illustration: {
            light: "https://hedgerow.tools/assets/apps/x-illustration-light.png",
            dark: "https://hedgerow.tools/assets/apps/x-illustration-light.png",
          },
        },
      ],
    }),
    ...SITE,
    "site/assets/apps/x-illustration-light.png": "png",
    "site/assets/apps/x-illustration-dark.png": "png",
  });
  try {
    assert.deepEqual(checkSource(root), { manual: false, problems: [], warnings: [] });
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("an illustration on another host or outside site/ is reported", () => {
  const root = repo({
    "catalog/apps.json": art({
      news: [
        {
          id: "n",
          illustration: {
            light: "https://example.com/a.png",
            dark: "https://hedgerow.tools/%2e%2e/README.md",
          },
        },
      ],
    }),
    "README.md": "x",
    ...SITE,
    "site/assets/apps/x-illustration-light.png": "png",
    "site/assets/apps/x-illustration-dark.png": "png",
  });
  try {
    assert.equal(checkSource(root).problems.length, 2);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("a news source must read a repository of the account of the apps", () => {
  for (const repo_ of [
    "Someone/Else",
    "ferdinand99/App",
    "Ferdinand99",
    "Ferdinand99/",
    "Ferdinand99/a/b",
    "Ferdinand99x/App",
    undefined,
  ]) {
    const root = repo({
      "catalog/apps.json": art({ news_sources: [{ id: "s", repo: repo_ }] }),
      ...SITE,
      "site/assets/apps/x-illustration-light.png": "png",
      "site/assets/apps/x-illustration-dark.png": "png",
    });
    try {
      const { problems } = checkSource(root);
      assert.equal(problems.length, 1, String(repo_));
      assert.match(problems[0], /news source s/);
    } finally {
      rmSync(root, { recursive: true });
    }
  }
});

const NOW = new Date("2026-12-13T00:00:00Z");
const pair = (expires) => ({
  "catalog/manual/catalog.json": JSON.stringify({ expires_at: expires }),
  "catalog/manual/catalog.json.sig": "sig",
});

test("a complete unexpired manual pair bypasses the automatic app license check", () => {
  const oldSource = JSON.stringify({
    apps: ["nimble-newt", "patient-partridge"].map((id) => ({
      id,
      icon_url: "https://hedgerow.tools/x.png",
      license: "free",
    })),
  });
  for (const source of [undefined, "{", oldSource]) {
    const files = source === undefined ? {} : { "catalog/apps.json": source };
    const root = repo({ ...pair("2027-01-12T00:00:00Z"), ...files, "site/x.png": "png" });
    try {
      assert.deepEqual(checkSource(root, NOW), { manual: true, problems: [], warnings: [] });
      assertPublishedAppLicenses(root, NOW);
    } finally {
      rmSync(root, { recursive: true });
    }
  }
});

test("a manual pair that expires within 7 days gives a warning", () => {
  const root = repo(pair("2026-12-19T00:00:00Z"));
  try {
    const r = checkSource(root, NOW);
    assert.equal(r.manual, true);
    assert.deepEqual(r.problems, []);
    assert.equal(r.warnings.length, 1);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("an expired manual pair is an error", () => {
  const root = repo(pair("2026-12-13T00:00:00Z"));
  try {
    const r = checkSource(root, NOW);
    assert.equal(r.problems.length, 1);
    assert.match(r.problems[0], /expired/);
  } finally {
    rmSync(root, { recursive: true });
  }
});

test("a manual catalog without a readable expires_at is an error", () => {
  for (const text of ["{}", "not json", '{"expires_at":"soon"}']) {
    const root = repo({
      "catalog/manual/catalog.json": text,
      "catalog/manual/catalog.json.sig": "sig",
    });
    try {
      assert.equal(checkSource(root, NOW).problems.length, 1);
    } finally {
      rmSync(root, { recursive: true });
    }
  }
});

test("half a manual pair is an error", () => {
  for (const only of ["catalog.json", "catalog.json.sig"]) {
    const root = repo({
      "catalog/apps.json": app("https://hedgerow.tools/a.svg"),
      [`catalog/manual/${only}`]: "x",
    });
    try {
      const r = checkSource(root);
      assert.equal(r.manual, false);
      assert.equal(r.problems.length, 1);
    } finally {
      rmSync(root, { recursive: true });
    }
  }
});
