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
    assert.deepEqual(checkSource(root), { manual: false, problems: [] });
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

test("a complete manual pair is published as it is and the source is not read", () => {
  const root = repo({
    "catalog/manual/catalog.json": "{}",
    "catalog/manual/catalog.json.sig": "sig",
  });
  try {
    assert.deepEqual(checkSource(root), { manual: true, problems: [] });
  } finally {
    rmSync(root, { recursive: true });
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
