# The Hedgerow app catalog

The desktop launcher shows the apps that this catalog lists and installs only files that are
verified against keys it already trusts. The format, the tool and what to do when a key is lost are
described in [`docs/catalog.md`](https://github.com/Ferdinand99/Hedgerow/blob/main/docs/catalog.md)
in the Hedgerow repository. This page is about the part that lives here.

## What is in this folder

| File | What it is |
|---|---|
| `apps.json` | The source of the catalog, written by hand: one entry per app, the `news_sources` (which apps' latest GitHub release becomes an item of the launcher's news carousel) and, when needed, `news_overrides` and hand-written `news`. The version of an app is not in it; the build reads it from the latest release of the app. |
| `check-source.mjs`, `check-source.test.mjs` | Checks the source before a build (every icon, screenshot and illustration it names is a file in `site/`, and every news source reads a repository of `Ferdinand99`) and finds out whether a pre-signed catalog is waiting in `manual/`. |
| `manual/` | Normally absent. See [Publishing a catalog that was signed by hand](#publishing-a-catalog-that-was-signed-by-hand). |

The catalog itself (`catalog.json` and `catalog.json.sig`) is never checked in. The Pages workflow
makes it and publishes it at <https://hedgerow.tools/catalog/v1/catalog.json> and
<https://hedgerow.tools/catalog/v1/catalog.json.sig>.

## How it is published

The workflow `.github/workflows/pages.yml` runs when the website or this folder changes on `main`,
every day at 04:17 UTC, when an app starts it after a release, and when started by hand.

1. **Build `hedgerow-tool`** from the Hedgerow repository, at the one commit that
   `.github/actions/install-hedgerow-tool` names, with `cargo install --locked`. The checksum of
   the binary is recorded, and every later job checks it before it runs the binary.
2. **Build the catalog** from `apps.json`: the tool reads the `latest.json` of every app, downloads
   the installers and checks them against the update key of the app, and sets the version, the
   sequence number and the expiry (30 days). No secrets are used in this job.
3. **Sign the catalog.** This is the only job that can read the signing key. It runs only for the
   `main` branch, in the `github-pages` environment, which also allows only `main`.
4. **Verify and deploy.** The deploy job checks the pair against the public keys that are built
   into the launcher, on the very files it is about to publish, and fails if they do not verify.

If any step fails, nothing is published. The site and the catalog that are already there stay as
they are, and the catalog stays valid until it expires. This also means that a failing catalog
build holds back changes to the website until it is fixed, because a Pages deployment replaces the
whole site.

The daily run keeps the published catalog about 29 days from expiry. GitHub switches off scheduled
workflows in a repository that has had no activity for 60 days, so a quiet repository needs a look
at the Actions tab at least every few weeks (or a monitor on the catalog address) to keep the
catalog from expiring.

Pull requests run `.github/workflows/catalog-check.yml`, without secrets: it builds the catalog
with `--no-artifacts`, which fails when an app declares a platform that its `latest.json` has no
file for, or when `min_version` is above the released version, and it checks that every icon,
screenshot and illustration exists in `site/`. The build step gets the token of the workflow, which the tool sends to api.github.com only; the news sources read the releases of the apps there.

## Secrets

Both are secrets of the `github-pages` environment, used only by the signing step:

- `CATALOG_SIGNING_KEY`: the secret key of the active catalog key (the `.key` file from
  `hedgerow-tool keygen`).
- `CATALOG_SIGNING_KEY_PASSWORD`: its password.

The public half is `crates/catalog/keys/catalog-primary.pub` in the Hedgerow repository.

## Adding or changing an app

1. Add or edit its entry in `apps.json`. The update key is the `plugins.updater.pubkey` of the
   app's `tauri.conf.json`. The names and texts need both English (`en`) and Norwegian (`nb`).
   Keep the access policy (`license`) separate from the optional display identifier (`license_id`).
   Check the SPDX identifier against the released app's manifests and update the source test.
   Omit it if unverified. The builder measures `download_bytes` from verified installers.
   Leave it out of the source, including platform entries.
2. Put the icon in `site/assets/apps/<id>.png` (a PNG of 256 x 256 pixels; the launcher draws only
   PNG from the network, so an SVG icon for the website goes beside it) and the screenshots (one
   light, one dark, PNG) in
   `site/assets/apps/screens/<id>/`.
3. Open a pull request. The check tells whether the catalog builds.

`min_version` is the oldest version that the launcher may offer. Raise it only to a version that
has been released.

## When an app releases

The release workflow of an app (Nimble Newt and Patient Partridge) can start the Pages workflow
here once its release is published, so the catalog follows at once instead of with the next daily
run. It runs `gh workflow run pages.yml --repo Ferdinand99/Ferdinand99.github.io --ref main`, using
the secret `HUB_DISPATCH_TOKEN` of the app repository. Without that secret the daily run picks the
release up within a day.

The token is a fine-grained personal access token with exactly this scope:

- For the Ferdinand99 account. Repository access: only `Ferdinand99/Ferdinand99.github.io`.
- Repository permissions: **Actions: Read and write**, and nothing else (Metadata: read is added
  by GitHub).

A run that signs and publishes can only come from `main`: the signing key is in an environment
that only `main` may use. A holder of the token can start the workflow on any existing branch (it
then builds without signing and publishes nothing), cancel or disable runs, or re-run an older run
of `main`. Re-running an older run republishes what `main` held at that time (the site and the
catalog source), signed again, which is a rollback to something that was once on `main`. They cannot
add anything that was never on `main`, change a file, push, create a release, read a secret or
change a setting. The worst case is a rollback to an older published state, or publishing stopped
until the token is revoked. A token with Contents: write would be far more powerful (it could
change what the catalog lists), which is why that scope is not used.

## Publishing a catalog that was signed by hand

This is the recovery path for a lost or leaked active key (see "Recovery" in `docs/catalog.md`).
Commit the pair to this folder:

```text
catalog/manual/catalog.json
catalog/manual/catalog.json.sig
```

When both files are there, the workflow builds and signs nothing. It runs
`hedgerow-tool catalog verify --embedded` on the pair and publishes the two files as they are; if
the check fails, nothing is published. Having only one of the two files is an error. The pair is
published again on every run until it is removed, so remove it (and put the signing secrets back)
once a launcher release with new keys is out. A pair expires like any catalog, at most 30 days
after it was built. The signature check does not look at time, so the workflow and the pull request
check read `expires_at` of the pair: they warn when it is less than 7 days away and fail once it
has passed, so an expired pair is never published again.

## News and illustrations

The launcher shows an illustration per app and a news carousel. Both come from the catalog:

- `illustration` of an app (or of a news source) is `{ light, dark }`, two addresses on
  `hedgerow.tools`. The files are in `site/assets/apps/` and are named
  `<app id>-illustration-light.png`. The launcher shows its illustrations on a light banner in both
  themes, so `dark` points at the same file as `light`; a drawing made for the dark theme can be
  added later without changing the format. `hedgerow-illustration-light.png` is the launcher's own
  (its default banner); it is not named in `apps.json`.
- `news_sources` lists the apps whose latest GitHub release (`v<major>.<minor>.<patch>` tag, not a
  draft or prerelease) becomes a news item when the catalog is built, with the title
  `<app> <version>` and the first user-facing feature of the release notes as text. An app with no
  such release (Mindful Magpie so far: its releases are `extension-v...`) makes no item. See
  [`docs/catalog.md`](https://github.com/Ferdinand99/Hedgerow/blob/main/docs/catalog.md) for the
  rules.
- To say it better than the release notes do, add an entry to `news_overrides` for the source and
  the exact version (title and text in English and Norwegian). It applies to that version only and
  can be removed when the next release is out.
