# Contributing

Thanks for helping keep the matrix accurate. This project is deliberately small:
a single JSON dataset and a static viewer. You do not need to build or install
anything to contribute data — you only need Node ≥ 18 to run the validator.

## What lives where

| Path | Purpose |
| --- | --- |
| `data/authenticators.json` | The dataset — the only file most contributions touch. |
| `data/authenticators.schema.json` | JSON Schema describing the dataset's shape. |
| `scripts/validate.mjs` | Zero-dependency validator (structure + referential integrity). |
| `index.html` | Self-contained viewer that renders the dataset. |

## The data model

`data/authenticators.json` has three top-level keys:

- **`meta`** — `schemaVersion`, `lastUpdated` (ISO `YYYY-MM-DD`), and a `sourceNote`.
- **`features`** — the canonical list of feature columns. Each has an `id`
  (machine key), a `label` (column header), and a `description`.
- **`authenticators`** — one entry (row) per authenticator.

### An authenticator entry

```json
{
  "id": "example-key",
  "name": "Example Security Key",
  "vendor": "Example Corp",
  "type": "roaming",
  "platforms": ["USB-C", "NFC"],
  "firstAvailable": "2024 (FIDO2)",
  "notes": "One or two sentences describing the authenticator.",
  "features": {
    "crossDeviceSync": { "value": "no", "note": "Hardware-bound; no sync." },
    "discoverableCredentials": { "value": "yes" }
  }
}
```

Field rules:

- **`id`** — lowercase, hyphen-separated, unique across authenticators (e.g. `yubikey-5`).
- **`type`** — either `"platform"` or `"roaming"`.
- **`platforms`** — a non-empty array of OSes, transports, or form factors.
- **`firstAvailable`** — free text; an approximate date or version is fine.
- **`features`** — a map from **feature id** to a support entry. Every key **must**
  match an `id` in the top-level `features` list, and every declared feature must
  be rated (use `"unknown"` when you genuinely don't know).

### Feature values

Each feature entry has a required `value` and an optional `note`:

| Value | Meaning | Symbol in the viewer |
| --- | --- | --- |
| `"yes"` | Supported | ✓ |
| `"no"` | Not supported | ✗ |
| `"partial"` | Partial / conditional (explain in a `note`) | ~ |
| `"unknown"` | Not verified / undocumented | ? |

Prefer `"partial"` or `"unknown"` with a clear `note` over guessing. WebAuthn
feature availability frequently depends on the **combination** of authenticator,
OS, and browser — say so in the note when it matters.

## Adding or correcting an entry

1. Edit `data/authenticators.json`.
2. To add a **new feature column**, add an object to the top-level `features`
   array **and** add a rating for that feature to **every** authenticator (the
   validator enforces this).
3. Bump `meta.lastUpdated` to today's date.
4. Run the validator:

   ```bash
   node scripts/validate.mjs
   ```

   It must print a success line and exit `0`. The same check runs in CI on every
   pull request.

5. Open a pull request. Please cite a source (vendor documentation, a spec, or a
   reproducible test) for any non-obvious change, especially when moving a value
   between `yes` / `no` / `partial`.

## Preview your change

Serve the folder over HTTP and open the page (the viewer fetches the JSON, so
opening `index.html` directly from disk will not work):

```bash
python3 -m http.server 8080
# then visit http://localhost:8080/
```

or `npm run serve`.

## Ground rules

- No runtime dependencies and no CDNs — keep everything self-contained.
- Keep notes factual, concise, and neutral.
- Accuracy over completeness: an honest `"unknown"` is more useful than a wrong `"yes"`.
