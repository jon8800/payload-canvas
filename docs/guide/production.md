# Production

## Production and Docker

- **Database schema.** In development, Payload's Postgres adapter pushes schema changes on `pnpm dev`. For production, create migrations with `pnpm payload migrate:create` and run them on start with `prodMigrations` in `postgresAdapter`, or run `pnpm payload migrate` in your deploy step. Never run `payload migrate` against a development database that uses push.
- **Standalone output** needs `outputFileTracingIncludes`. See [step 8](./install.md#standalone-output).
- **Media.** Keep `public/media` (or your upload directory) on a volume.
- **Secrets.** `PAYLOAD_SECRET` and `DATABASE_URL` are read at runtime.
- The starter app in this repository has a working `Dockerfile` for a pnpm monorepo.

## Deploying

Run **one server process** for the app. Live sessions, the event streams and the record that protects the other fields live in that process's memory. Several app servers, a cluster or a serverless platform would split one document's editors across processes, and they would not see each other's edits.

Put a reverse proxy in front for TLS. This nginx config works:

```nginx
server {
  listen 443 ssl;
  http2 on;                      # recommended, see below
  server_name example.com;
  # ssl_certificate …; ssl_certificate_key …;

  client_max_body_size 50m;      # media uploads

  gzip on;                       # the app has compress: false, so nginx compresses
  gzip_proxied any;
  gzip_types text/css application/javascript application/json image/svg+xml text/x-component;
  # text/html is always compressed. text/event-stream is not in the list, so it stays uncompressed.

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Connection '';   # HTTP/1.1 to the app, without "Connection: close"
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Notes:

- **The event stream must not be buffered.** The live endpoint (`/api/builder/live/…/events`) sends `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform`, so nginx streams it and compression skips it. Next's own compression is off (`compress: false`, install step 9), so the stream is never compressed inside the app either. Behind nginx, an edit reaches the other editors in about 10 ms. With another proxy or a CDN, turn off response buffering and compression for `text/event-stream`.
- **Idle streams stay open.** The server sends a heartbeat every 10 s (`live.heartbeatMs`). That is well inside nginx's default `proxy_read_timeout` of 60 s. If you raise the heartbeat interval, keep it below your proxy's read timeout.
- **Use HTTP/2 to the browser.** Over HTTP/1.1 a browser opens at most 6 connections per site, and each open builder tab keeps one of them for its event stream. With several builder tabs open, the admin and the site in the same browser start to wait for connections. HTTP/2 sends everything over one connection.
- **Database schema.** This version keeps Payload's document lock on for builder collections (earlier versions set `lockDocuments: false`). That adds one column per builder collection to `payload_locked_documents_rels`. Create a migration (`pnpm payload migrate:create`) and run it before you start the new version, or every save of a builder document fails with "column … does not exist".
- **References need a migration too.** The `builderRefs` field (see [References and Used in](./references.md#references-and-used-in)) adds columns to the `_rels` tables of every builder collection and their version tables. Create a migration with `pnpm payload migrate:create` before you deploy, then run `backfillReferences(payload)` once.

## Stored layouts: upgrade and compile again

The plugin adds two commands to Payload's CLI (0.6.22). Both read every builder collection: the documents (the published pages), their drafts and older versions, the templates and the saved sections. Both are a dry run unless you add the word `write`.

```bash
pnpm payload canvas:upgrade          # report which layouts the block upgrades would change
pnpm payload canvas:upgrade write    # write them

pnpm payload canvas:css              # report which stored CSS is out of date
pnpm payload canvas:css write        # compile it again and write it
pnpm payload canvas:css write force  # compile every layout; write the ones whose CSS text changed
```

- **`canvas:upgrade`** runs each block definition's `upgrade` on every stored layout. The builder runs `upgrade` only when it opens a layout, so a published page keeps an old shape (for example a button's `arrow: true`, now `icon: 'arrowRight'`) until someone publishes it again. After this command, every page, draft and version has the new shape, and your components can stop reading the old one. The command also compiles the CSS of each changed layout, when the upgrade changed its classes. Then it refreshes the "Used in" records of the changed collections.
- **`canvas:css`** compiles the stored `<field>Css` again where its hash no longer matches: the layout's classes changed (for example after an SQL update renamed classes in stored layouts), or the CSS entry or the theme's variable names changed. It reads the documents and the latest version of each. `force` also compiles layouts whose hash is current, for example after a Tailwind update.
- **What a write changes.** Only the changed rows, and only the layout field and its CSS field. The writes go through the database adapter (`updateOne`, `updateVersion`) with `updatedAt: null`. So no hooks run, no new versions are made, `_status` stays (a published page stays published), and `updatedAt` stays. A second run finds nothing to change.
- **Words after the command:** `write`, `force`, `collections=pages,posts` (only these collections) and `versions=all|latest|none`. `--write` works too.
- **Before a run,** close every builder tab. An open builder keeps its own copy of the layout and saves it again.
- **After a run,** clear the site's cache: the writes skip the hooks that do it. Save any document, or restart the server.
- **Left out:** a collection whose builder edits its own Payload `blocks` field. The builder upgrades those blocks when it reads them, and the field stores no CSS. On MongoDB the versions are left out (a partial write would replace the whole stored version).
- An app command with the same key (`config.bin`) wins over the plugin's.

The same work from your own script, with a report object:

```ts
// scripts/upgrade-layouts.ts — run with: pnpm payload run scripts/upgrade-layouts.ts
import { getPayload } from 'payload'
import config from '@payload-config'
import { formatStoredLayoutsReport, recompileStoredCss, upgradeStoredLayouts } from 'payload-canvas'

const payload = await getPayload({ config })
const dryRun = !process.argv.includes('write')
console.log(formatStoredLayoutsReport(await upgradeStoredLayouts(payload, { dryRun })))
console.log(formatStoredLayoutsReport(await recompileStoredCss(payload, { dryRun, collections: ['pages'] })))
process.exit(0)
```

Options of both: `dryRun` (default `true`), `collections`, `versions` (`'all'`, `'latest'` or `'none'`; default `'all'` for the upgrade and `'latest'` for the CSS) and `log`. `upgradeStoredLayouts` takes `blocks` (default: the plugin's blocks); `recompileStoredCss` takes `force`. The report lists, per collection, the documents and versions found and changed, the block types that changed, and the errors. A layout whose CSS does not compile keeps its old CSS, and the report names it.
