import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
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

test("a complete manual pair that is far from expiry is published as it is", () => {
  const root = repo(pair("2027-01-12T00:00:00Z"));
  try {
    assert.deepEqual(checkSource(root, NOW), { manual: true, problems: [], warnings: [] });
  } finally {
    rmSync(root, { recursive: true });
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
