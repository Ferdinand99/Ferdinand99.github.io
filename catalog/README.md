# The Hedgerow app catalog

The desktop launcher shows the apps that this catalog lists and installs only files that are
verified against keys it already trusts. The format, the tool and what to do when a key is lost are
described in [`docs/catalog.md`](https://github.com/Ferdinand99/Hedgerow/blob/main/docs/catalog.md)
in the Hedgerow repository. This page is about the part that lives here.

## What is in this folder

| File | What it is |
|---|---|
| `apps.json` | The source of the catalog, written by hand: one entry per app. The version of an app is not in it; the build reads it from the latest release of the app. |
| `check-source.mjs`, `check-source.test.mjs` | Checks the source before a build (every icon and screenshot it names is a file in `site/`) and finds out whether a pre-signed catalog is waiting in `manual/`. |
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
file for, or when `min_version` is above the released version, and it checks that every icon and
screenshot exists in `site/`.

## Secrets

Both are secrets of the `github-pages` environment, used only by the signing step:

- `CATALOG_SIGNING_KEY`: the secret key of the active catalog key (the `.key` file from
  `hedgerow-tool keygen`).
- `CATALOG_SIGNING_KEY_PASSWORD`: its password.

The public half is `crates/catalog/keys/catalog-primary.pub` in the Hedgerow repository.

## Adding or changing an app

1. Add or edit its entry in `apps.json`. The update key is the `plugins.updater.pubkey` of the
   app's `tauri.conf.json`. The names and texts need both English (`en`) and Norwegian (`nb`).
2. Put the icon in `site/assets/apps/<id>.svg` and the screenshots (one light, one dark, PNG) in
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

- Resource owner: the account that owns the repositories. Repository access: only
  `Ferdinand99/Ferdinand99.github.io`.
- Repository permissions: **Actions: Read and write**, and nothing else (Metadata: read is added
  by GitHub).

What it can do: start, cancel and re-run workflows of this repository, list and disable them. What
it cannot do: change a file, push, create a release, read a secret or change a setting. A started
run always uses the workflow file on `main`, and signing needs the `main` branch, so a holder of the
token cannot make this repository sign or publish anything other than what is on `main`. The worst
a holder can do is stop the daily run (cancel runs, disable the workflow), which delays the
catalog; the daily run's expiry is the clock that makes this visible. A token with Contents: write
would be far more powerful (it could change what the catalog lists), which is why that scope is not
used.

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
