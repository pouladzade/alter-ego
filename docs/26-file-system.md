# 26 — File system and file formats

Status: **designed 2026-12-17, not built.** The owner decided that alter-ego needs
its own file format beside the database. The vault is for secrets: credentials, credit cards,
passport, deeds. Other documents, photos and videos follow rules. This document is that design. The building blocks marked "checked" were
tried on synthetic data; everything else is intended behavior with a gate in
[12](12-roadmap-validation.md).

## The idea in five rules

1. **The database is the working memory.** While the app runs, SQLite is the only
   truth for records. Files never compete with it.
2. **Originals are files.** Documents, photos and videos stay whole and unchanged.
3. **One container format leaves and enters the app.** It has three kinds: `.ego`,
   `.vault` and `.expert`.
4. **Open contents.** Inside are JSON, JSON Lines, Markdown and the original files.
   Nothing needs alter-ego to be understood.
5. **Secrets are sealed, everything else follows rules.** The vault opens only for the owner,
   or for one task the owner allowed.

| Kind      | What it is                      | Used for                                           | Encrypted |
| --------- | ------------------------------- | -------------------------------------------------- | --------- |
| `.ego`    | The whole clone                 | New laptop, long-term keeping                      | Always    |
| `.vault`  | The vault, or one section of it | Moving secrets between alter-ego installs          | Always    |
| `.expert` | An installable skill            | Adding an agent ([28](28-expert-specification.md)) | No        |

A document for another person (a tax advisor, a landlord) is **not** a `.vault`,
because they do not have alter-ego. It is a [share package](#share-packages).

## Where everything lives

```text
<data directory>/
├── alter-ego.sqlite        all records: facts, history, document records, limits, log
├── keys/keyring.json       wrapped keys only, never a usable key
├── objects/ab/<object id>  original files, encrypted, never edited in place
├── sealed/<section>.records  names and values in the vault, encrypted
├── sealed/<section>.index    its keyword index, encrypted, can be rebuilt
├── experts/<id>/<version>/ installed experts, read-only (today in the database)
├── staging/<id>/           quarantine for imports and uploads
├── derived/                thumbnails and text-recognition cache, can be deleted
├── models/                 local AI models
├── logs/
└── tmp/
```

- The directory belongs to the owner only (`0700`, files `0600`).
- `objects/` replaces today's `vault/blobs/`. Names and folders live in the database,
  so a file name can never escape the directory. This is how the store works today.
- There are no readable folders inside the data directory, because they would become a
  second truth. `ops export --plain` writes a normal folder tree on request.
- The browser profile stays outside, as today ([16](16-operations.md)).

## Vault, documents, media

Decided by the owner on 2026-12-17: the vault is for secrets, not for pictures and videos.

|               | Vault                                              | Documents                                       | Photos and videos               |
| ------------- | -------------------------------------------------- | ----------------------------------------------- | ------------------------------- |
| Holds         | Credentials, cards, passport and ID, deeds, health | CV, payslips, tax papers, contracts, letters    | The owner's normal folders      |
| Stored        | Encrypted, sealed                                  | Encrypted files, readable while the app is open | Where they are, as normal files |
| Controlled by | Unlock, or a pass for one task                     | A sharing rule per group                        | Rules, later also gatekeepers   |

### The vault

One vault with sections. The owner can add sections. Each has its own key, so one section can be
exported alone.

| Section     | Holds                                                    |
| ----------- | -------------------------------------------------------- |
| `passwords` | Logins, each tied to its own site                        |
| `cards`     | Credit and bank cards, without security codes and PINs   |
| `identity`  | Passport, residence permit, birth certificate            |
| `deeds`     | Property deeds, powers of attorney, wills                |
| `health`    | Reports, prescriptions (proposed here: the most private) |

- **Locking.** The vault needs the passphrase again. It locks after 15 minutes without use and
  when the app stops. A task that needs it waits in the state `needs_unlock`, unless it has a
  task pass.
- **Filling in.** The model asks for "my card" and never sees the value. The app fills it in,
  only on the site tied to that item. The website itself then has the value, and a page with
  hostile scripts could misuse it; that risk remains.
- **Logins stay rare.** The browser keeps its signed-in sessions, so the clone normally needs no
  password. A card already saved at a shop needs no card from the vault.
- **Not stored:** the app's own passphrase and recovery code, and the computer's administrator
  password.

### Documents

Documents are grouped. Each group has a sharing rule, which the owner can change.

| Group      | Holds                               | Starting rule for sending      |
| ---------- | ----------------------------------- | ------------------------------ |
| `work`     | CV, certificates, references        | Alone, to the task's recipient |
| `tax`      | Payslips, returns, receipts by year | Ask                            |
| `finance`  | Bank statements, contracts          | Ask                            |
| `housing`  | Rental contract, credit report      | Ask                            |
| `personal` | Letters and notes                   | Ask                            |

Experts can read the groups they declared in `needs.documents` while the app is unlocked, so the tax expert can work
without stopping. Only sending asks.

### Task pass

A task pass lets the clone use sealed data while the owner is away. The owner approves it
once, and it names everything:

| Part      | Example                          |
| --------- | -------------------------------- |
| Contents  | The passport scan                |
| Recipient | One landlord, one site           |
| Purpose   | One apartment application        |
| Ends      | After one use, or after 48 hours |

When the owner approves the pass, the app copies just those items into a small packet,
encrypted with the documents key. The task reads the packet; the vault stays locked. The packet
is deleted when the pass ends.

A sealed value can be filled in only on the site and in the field named by the pass. Each use
is a `disclose` effect in the ledger ([28](28-expert-specification.md)).

After a restart nothing runs until the owner signs in. That is a deliberate limit of working
unattended.

## Document records

Each original has one record in the database. The file says what was signed; the record
makes it useful.

```json
{
  "id": "01J...",
  "doc_type": "de.residence-permit@1",
  "place": "vault/identity",
  "title": null,
  "holder": "entity:owner",
  "issuer": "entity:01J...",
  "issued": "2025-06-01",
  "valid_until": "2028-05-31",
  "period": null,
  "object": "hmac-...",
  "relations": [{ "rel": "supersedes", "id": "01H..." }],
  "fields": { "number": "seal:01J.../number" },
  "review": "confirmed",
  "retention_until": null,
  "extra": {}
}
```

- **One envelope, many types.** Dates, holder, issuer, period and relations are ordinary
  columns. Everything special to a type goes in `fields`, checked against a document type.
- **Document types are data.** A type is a schema file. The core ships common ones and
  an expert can bring more, so a new kind of document needs no migration.
- **Fields are proposals.** A value read from a document becomes a fact only after the
  owner confirms it. The fact then names the document as its source
  ([03](03-memory-knowledge-graph.md)).
- **Reminders work while sealed.** The section, document type and dates of a vault document stay
  readable, so the clone can warn before a permit expires. The owner's title, the file, its text
  and its values do not: a title alone could reveal an illness.
- **Sealed values have one home.** They live in the section's encrypted `records` file, which is
  real data and is exported. The main database, including confirmed facts, holds only a
  `seal:` reference.

### Document sets

A set is a checklist, for example "German tax return, employee":

```json
{
  "id": "de.tax-return.employee@1",
  "for": "period",
  "slots": [
    { "doc_type": "de.wage-tax-certificate@1", "min": 1 },
    { "doc_type": "de.health-insurance-certificate@1", "min": 1 },
    { "doc_type": "receipt@1", "min": 0 }
  ]
}
```

What is missing is worked out when asked and never stored, so it cannot be out of date.

### Disclosure log

Whenever a document or a sealed value leaves the laptop, one row records what, to whom,
for which purpose, by which expert and task, and which limit, pass or approval allowed it.
The log answers "who has my payslip?". It is the table `disclosure_record`, and each row points to
its row in the effect ledger ([28](28-expert-specification.md)).

## The owner's own folders

Photos, videos and downloads stay where they are, as normal files. They are never vault
content. The clone **catalogues** them and copies nothing, unless the owner stores one file as
a document or puts it in the vault.

| Question                      | Answer                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------- |
| Which folders?                | Only roots the owner adds. Hidden folders, keys and browser profiles are refused |
| What identifies a file?       | Root and relative path, with size, time and content hash as evidence             |
| What if it moves?             | Same content at a new path is "moved", not "deleted and new"                     |
| What if a drive is unplugged? | The whole root is `offline`. Nothing is marked missing                           |
| Symbolic links?               | Recorded, never followed out of the root                                         |
| Huge videos?                  | A quick fingerprint first, the full hash when the laptop is idle                 |
| How are changes noticed?      | A regular scan is the truth; file-watching is only a hint                        |

Every rename, move or delete the clone makes is written to an undo journal **before** it
happens. When content is overwritten, the old content is kept for the undo; above a size the
owner sets, the clone asks first instead. Delete means the system trash. Permanent deletion
always asks.

### Photos and videos: rules now, gatekeepers later

**Rules** are set by the owner and checked in code. They can use what is known without looking
into the picture: folder, date, place, size, type and album.

| Example rule                          | Effect it controls |
| ------------------------------------- | ------------------ |
| Sort by year and place                | `local_write`      |
| Never share anything from "Family"    | `disclose`         |
| Never post a photo without asking     | `publish`          |
| Duplicates go to the trash, with undo | `local_write`      |

Without a rule, the clone may look and suggest; sharing, posting and permanent deletion ask.

**Gatekeepers** come later. A gatekeeper is a check that looks at the content of a photo or video
before it is moved, shared or posted.

- It answers pass or hold. It can only make a rule stricter, never looser.
- It runs on the laptop. If it fails or is unsure, the answer is hold.
- Examples: people or children in the picture, a visible address, a passport or card. For the
  last one it suggests moving the file to the vault.
- It can be wrong, so it adds to the rules and never replaces them.

## Encryption

```mermaid
flowchart TD
    P[Passphrase] --> W1[Wraps the documents key]
    P --> W2[Wraps the vault key]
    R[Printed recovery code] --> W3[Wraps both keys again]
    W1 --> O[Documents key: from sign-in until the app stops]
    W2 --> C[Vault key: asked again, time limited]
    O --> F1[Document files]
    C --> V2[One key per vault section]
    V2 --> F2[Files, sealed records, sealed index]
```

- **Two separate keys.** Each is random and wrapped on its own. Signing in unwraps only the
  documents key and then forgets the passphrase, so the running app cannot open the vault by
  itself. There is no master key above both.
- **Recovery.** Changing the passphrase rewraps the two keys; no file is rewritten. **If the
  passphrase and the recovery code are both lost, the data is lost.** The app says so at setup.
- **Files.** Each file starts with a random salt. Its key is derived from the documents key or
  the section key, and the salt (HKDF-SHA256). The content is AES-256-GCM in 64 KiB chunks; the nonce holds the chunk
  number and a last-chunk mark, and the header is authenticated. Large videos use little memory
  and a cut-off file is detected. Checked: 256 MiB in 0.14 s.
- **Names.** A live object id is a keyed hash (HMAC) of the content, so nobody can check from
  outside whether a known document is stored. Identical files are stored once, but
  never shared between documents and the vault. The plain SHA-256 and the size are kept in the
  records (for the vault, in its sealed records), because exports need them.
- **Passphrase.** scrypt with N = 2^17 (checked: 0.25 s; the memory limit must be raised).
  Argon2 is not available in the supported Node.js 22.
- **Vault search.** Vault text never enters the main database. Each section has its own
  index of names and keywords, opened in memory while unlocked and written back encrypted
  in one atomic replace. Checked: SQLite opens such an index, with full-text search, from
  memory. Secrets are found by name, so the vault has no search by meaning. Ordinary documents,
  tax papers included, have both.

**Honest limits.** The main database holds facts, history and document text, tax papers
included, in readable form, so **full-disk encryption is the required baseline**, and `ops doctor` will warn when
it is missing. Encryption does not protect against malware that runs as the owner while the
app is unlocked ([06](06-security-authority.md)).

### What the AI model may see

The language models run at a provider, so some values never go there.

| Class         | Example                                      | Rule                                                             |
| ------------- | -------------------------------------------- | ---------------------------------------------------------------- |
| `normal`      | Job title, salary                            | Sent only when the expert declared it and the purpose allows it  |
| `never_model` | Password, card number, passport number, IBAN | The model writes `{{seal:passport.number}}`; the app fills it in |

After filling a value, the app gives the model only the page's text, never a screenshot, and
masks the value in it, also when reformatted. Values shorter than six characters cannot be
masked safely, so card security codes and PINs are not stored; the owner types them. Every value
in the `passwords` and `cards` sections is `never_model`. Images and text of vault documents are
never sent. Reading values from them happens on the laptop; what cannot be read locally is typed
in by the owner.

Ordinary documents can be sent to the provider when a task needs them. For the tax expert that
includes tax papers, with IBAN and tax number still held back where they are recognised.

## The container

The `.expert` kind is built in a simpler form: all text, no list of entries ([28](28-expert-specification.md),
section 2). The rest of this section is the design for `.ego` and `.vault`.

All three kinds have the same shape, in an uncompressed `tar` archive (pax profile, which
allows very large files). `manifest.json` is always the first entry, the order matches its list,
and an entry that is not listed is refused.

```text
manifest.json                 format, kind, versions, list of entries with hashes
records/<area>/<table>.jsonl  one record per line (.ego and .vault)
objects/<sha256>              original files (.ego and .vault)
content/...                   expert files (.expert, see 28)
```

```json
{
  "format": "alter-ego/1.0",
  "kind": "ego",
  "id": "01J...",
  "created_at": "2026-12-17T10:00:00Z",
  "created_by": "alter-ego 0.5.0",
  "requires": { "core": ">=0.5" },
  "entries": [{ "path": "records/identity/claim.jsonl", "bytes": 48211, "sha256": "..." }]
}
```

`.ego` and `.vault` are encrypted as one stream around the whole archive, so not even the
list of files is visible from outside. The envelope is the open
[age](https://age-encryption.org/v1) format with a passphrase the owner chooses for that
export, so standard tools can open the file without alter-ego. Checked with the TypeScript
library: 2 GiB encrypted and decrypted in 16 s using about 210 MB of memory, and one changed
byte was refused.

Inside the envelope objects are named by plain SHA-256, because the live names depend on keys
that are never exported. On import the app gives them new live names.

### What a `.ego` contains

| Area        | Records                                                           |
| ----------- | ----------------------------------------------------------------- |
| `identity`  | People and organisations, aliases, facts, relationships, evidence |
| `memory`    | Conversations, events, goals, cases, drafts, decisions            |
| `voice`     | Writing examples the owner chose, style rules                     |
| `documents` | Document records, versions, sets, photo rules, disclosure log     |
| `vault`     | Vault records, when the owner includes the vault                  |
| `authority` | Limits, approvals, audit log                                      |
| `experts`   | Installed experts with their files, settings and review           |
| `objects/`  | Every original document, and vault files when included            |

It is a complete copy of the canonical tables, one file per table, sorted by id, not a summary.
A summary would lose where facts came from and what they replaced. Every table is declared as
`canonical`, `derived`, `secret` or `local`, and a test fails when a new table has no
declaration, so nothing is left out by accident.

The app asks at each export whether to include the vault. Photos and videos in the owner's
own folders are not copied; the catalogue and its rules are listed.

**Never inside:** the app's own passphrase, sign-in sessions, browser profiles, the keyring, search
indexes, vectors, thumbnails and models. They are rebuilt or set up again.

### Rules for the format

1. **Versions.** `major.minor`. A newer minor version is readable; an unknown major version
   is refused with a clear message. Every later release must open every earlier major.
2. **Canonical JSON** (RFC 8785), UTF-8, Unix line endings, normalised file names. The same
   content always gives the same bytes.
3. **Unknown fields survive.** They are kept in `extra` and written back on export. An unknown
   table stops the import, because silently dropping it would lose data.
4. **All or nothing.** Everything is checked in `staging/` first: total size and count limits,
   paths, duplicates, hashes, schemas, references. One failure imports nothing.
5. **No links, devices or absolute paths** in the archive. Object names come from hashes.
6. **JSON and Markdown only.** No YAML, which needs another parser and guesses types.

### What a `.vault` contains

The records, versions and originals of the chosen vault sections. People and
organisations it mentions are included as short stubs with a name. Facts, history and limits
are not included.

### Import

| Case                                    | Version 1                                                                    |
| --------------------------------------- | ---------------------------------------------------------------------------- |
| `.ego` into an empty app                | Full restore                                                                 |
| `.ego` into an app in use               | Refused                                                                      |
| `.vault` from someone else              | Added as a separate section. Its values stay proposals, not facts            |
| `.vault` that came from this same clone | Known documents are skipped, forgotten ones stay forgotten, others are added |
| Merging two clones                      | Not in version 1                                                             |

Restoring an old `.ego` brings back what was deleted after it was made. The app says so before
the restore, with the date of the file.

### Share packages

For a person without alter-ego: a folder or archive with ordinary PDFs, a readable index,
and an optional passphrase. It contains only what was selected, and it is written to the
disclosure log.

## How this relates to backup

| Need                                | Use                                                     |
| ----------------------------------- | ------------------------------------------------------- |
| Undo a bad day, same app version    | `ops backup` and `ops restore` ([16](16-operations.md)) |
| Move to a new laptop or app version | `.ego`                                                  |
| Read your data without the app      | `ops export --plain`                                    |
| Give documents to someone           | Share package                                           |

Today's backup is not suitable as the long-term format: it loads whole files into memory,
uses a weaker key setting, keeps file hashes readable in its manifest, and is unencrypted by
default. It should adopt the same chunk encryption and key slots.

## Forgetting

Deleting a document removes its file, text, index entries, thumbnails, proposed values, and
writing examples taken from it. What remains is a small marker: id, place, document type, and
date of deletion. The disclosure log needs it, and it keeps a later `.vault` import from bringing
the document back. Confirmed facts stay but lose the source, and the owner is asked about them.
Copies already exported, backed up or sent cannot be recalled; the export list and the
disclosure log show where they went.

Moving a document into the vault removes its text from the main database, the
write-ahead log, and free pages (`secure_delete`, a truncating checkpoint, and `VACUUM`). Older
backups still contain it, and the app says so.

## Threats and answers

| Threat                       | Answer                                                               |
| ---------------------------- | -------------------------------------------------------------------- |
| Archive bomb or path escape  | No compression; size and count limits; names from hashes; staging    |
| Someone else's `.vault`      | Separate section, different holder, nothing becomes a fact by itself |
| Stolen laptop                | Disk encryption, plus the sealed vault                               |
| Fake or wrong website        | A secret is filled in only on its own site                           |
| Leaked `.ego`                | Strong key setting, no readable file list or hashes                  |
| Model provider sees too much | Field classes, local reading of vault documents, masking             |
| Broken or cut-off file       | Authenticated chunks, last-chunk mark, all-or-nothing import         |
| Passphrase forgotten         | Recovery code                                                        |

## Moving from today's layout

Today there is one document store: `vault/blobs/<2 hex>/<sha256>`, unencrypted by the app,
PDF and text only, 20 MB per file. It is called a vault in the code but it is a document store.

1. Back up automatically.
2. Create the keyring, the document groups and an empty vault.
3. Encrypt each blob into `objects/` and verify it by reading it back.
4. Put every existing document in the group `personal` and let the owner sort them.
5. Remove the old blobs only after every object verifies.

Until this is built, the owner should not store secrets, identity, tax or health documents in the
app.

## Build slices and gates

| Slice               | Gate                                                                                                                                                                                      |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Objects and keys | A 5 GB file in bounded memory; one changed byte is refused; the recovery code works                                                                                                       |
| 2. Vault, records   | Text, titles and values of the locked vault appear nowhere in the database, its log files, the app logs or search, also after moving a document in; a secret is refused on any other site |
| 3. `.ego`           | Export, import into an empty app, export again: everything under `records/` is byte-for-byte identical                                                                                    |
| 4. Sets, reminders  | A test tax year lists exactly the missing documents                                                                                                                                       |
| 5. Catalogue, rules | Move, rename, duplicate and unplugged drive are all recognised; every change is undone; no photo is shared against a rule                                                                 |
| 6. Sharing          | A share package opens with standard tools and is in the disclosure log                                                                                                                    |

**Built, slice 1 (library only, not yet used):** `packages/storage/src/crypto/` — a keyring (`keys/keyring.json`) that wraps separate documents and vault keys with the passphrase and a printed recovery code, 64 KiB chunked AES-256-GCM object encryption, and a content-addressed object store. The library and its tests pass `pnpm check`.

**Left out of version 1:** merging clones, signatures, synchronising two laptops, photo and
video gatekeepers (they come with media understanding in phase 7), and face recognition.

## Open for the owner

Recommended answers are already used above; each can be changed before its slice starts.

1. The vault while the owner is away: **only with a task pass.**
2. Readable main database: **accepted, with full-disk encryption required.**
3. Recovery code on paper: **yes.**
4. Cloud models reading vault documents: **no.**
5. The vault inside a `.ego`: **asked at every export.**
