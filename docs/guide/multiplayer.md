# Multiplayer editing

Several people can have the same page open in the builder. Each change shows for the others at once, with their selections and pointers in their own color. AI agents over MCP join the same way.

How it works:

- The server keeps one live session per open document, in memory. The session holds the layout and a sequence number `seq`.
- Live editing requires access to the newest draft. Read access limited to published documents does not grant access to the live draft.
- This also applies before the first draft save. The server checks collection read access on every streamed event and live edit. Query rules on the layout field cannot be checked against unsaved edits, so they refuse live editing. Other query rules use Payload's current stored document. A user role change applies after reconnecting.
- After each committed save, the session reads the document's other fields again. Block access checks use those current fields, including for events still waiting to be sent. If the read fails, the check refuses access.
- An editor applies its own change at once, then sends it to `commit`. The server applies changes in the order they arrive, raises `seq` by 1, and sends each change to every open editor. A change that no longer applies (for example, someone deleted its block) is rejected, and that editor drops it.
- The server saves the session as a draft about 1 second after the last change (at the latest every 5 seconds). The save runs as the person who made the last change, with their access rules, and the normal save hook compiles the CSS.
- For native JSON layouts, an open session protects its unsaved layout from other document saves. Publish first saves pending edits and stops if that save fails. Payload's own version restore replaces the session from the restored version after commit. Existing Payload blocks fields follow the authoritative stored field, as described above.
- Builder Restore and Revert pause background layout saves and outside layout sync until their save finishes. Concurrent actions run in order. Flush waits for an active action. Other JSON document saves during the action return 409; retry after it finishes. This includes Publish if the action starts after its flush. A failed action keeps earlier unsaved edits, and outside saves remain authoritative.
- Flush also waits for a committed save's field-hook changes to reach the live session. Other guarded JSON saves return 409 while those changes wait. Retry after they apply. Background saves resume automatically.
- Every editor gets a `saved` event after each save and a `published` event after Publish, Unpublish or Revert, so the top bar shows the same status for everyone.
- The session closes 60 seconds after the last editor leaves and its draft is saved.

The other fields (title, slug, SEO, …) are edited in Payload's Edit view or in the builder's **Page settings** drawer. They are protected in two ways:

- **Payload's document lock stays on.** The first person who changes a field in the Edit view or the settings drawer takes the lock. A second person who opens the form sees Payload's "locked by" dialog and can view it read-only or take over. The builder view itself never takes the lock, so layout editing, Publish, Unpublish, Revert and AI edits keep working while someone has the form open. These saves skip the lock and keep it.
- **Out-of-date forms cannot undo newer changes.** Payload removes the lock after every save of the lock holder, autosave included, so on a collection with autosave the lock is often gone. The plugin therefore also checks each save from the Edit view or the drawer. If the form was loaded before someone else changed a field, and the save would put back the old value, the save fails with 409: "Not saved. Ana changed Title after you opened this form. Reload it to get their changes, then make your edit again." The record of who changed what lives in server memory, so it starts empty after a restart. Two tabs of the same person are not checked against each other.

To turn the lock off for a collection, set `lockDocuments: false` on it. The out-of-date check still runs.

Saves of one document never overlap: Payload's update reads the newest version and writes the whole version back, so a session save and a settings autosave that overlap could put back the other one's old values. The plugin lets one update of a builder document run at a time, from Payload's read to the commit of its database transaction. Saves of different documents still run at the same time. Like the sessions, this works inside one server process.

Limits:

- Sessions live in the memory of one server process. The server that opens a document takes a lease on it (a row in the hidden `builder-live-leases` collection), so two servers never edit the same document at once: the other one shows "This page is open on another server" and connects as soon as the first lets go, at most 30 seconds after it stops. Rolling deploys are safe. With more than one app server, route admin requests to one of them (sticky routing).
- Builder collections disable bulk editing. Bulk updates (`payload.update` with `where`) return 403 or 409, because Payload reads every document before it writes the first. Use `updateEach(payload, { collection, where, data })` from `payload-canvas/live`: it updates each document by ID, and `data` may be a function of the document. The list still offers Publish and Unpublish for the selected rows (see [Publish and Unpublish in the list](#publish-and-unpublish-in-the-list)). Bulk Edit, trash changes and folder moves are unavailable; use the document's Edit view. Permanent bulk delete still works.
- Two people who change the same prop at the same time: the later change wins.
- On SIGINT/SIGTERM the plugin saves unsaved session edits before the process exits. To make that possible, it holds back `process.exit` for at most 3 seconds, and only while unsaved edits exist. A hard kill (`SIGKILL`, a crash) can still lose the last 1–5 seconds of edits.
- Two people typing in the same text field at the same moment: the later value wins for the whole field.

## Publish and Unpublish in the list

Tick rows in the list of a builder collection. The selection bar shows **Publish**, **Unpublish** and **Delete** ("3 selected — Publish Unpublish Delete"), in the place and with the confirm dialog of Payload's own buttons. The collection needs drafts, and the user needs update permission. Other collections do not change.

- **Each document is saved by ID, one after the other.** Payload's own bulk Publish sends one update for all rows, which the write gate refuses. The plugin first finds the documents (the ticked rows, or the list's filter and search after "Select all"), with the user's own read access. Then it saves each one with the request Payload sends for a single document, so every save waits for that document's gate.
- **Publish** makes the newest draft the published version, as the Publish button in the Edit view does. A row that is published already, with no newer draft, is skipped.
- **Unpublish** sets the document back to draft, as the Unpublish button in the Edit view does. The newest draft stays the document's content. A row that is not published is skipped.
- **One failure does not stop the rest.** A toast says how many documents were saved ("Updated 7 Pages successfully."). A second toast lists the ones that were not, each with the reason ("Unable to update 1 out of 8 Pages. Contact: The following field is invalid: Title"). It stays until you close it.
- **Edit stays off.** Bulk Edit writes one field on many documents with one update. That update reads every document before it writes any, so it could write over a save that another editor makes in between. Open each document to edit it.

The buttons are the admin component `payload-canvas/client#BulkStatusActions`, which the plugin adds to `admin.components.beforeListTable` of each builder collection. Run `payload generate:importmap` after you update the package. Payload has no slot inside its selection bar, so the component moves its buttons into Payload's bar. If a later Payload version has no such bar, the buttons show in a bar of their own above the table.

## Comments on the canvas

Team members leave comments on blocks, reply, and resolve them, as in Figma or Webflow. Everyone with the page open sees new comments, replies and changes at once.

In the builder:

- Click the speech bubble in the top bar, or press **C**, for comment mode. The comments panel takes the inspector's place. Press **C** or **Esc** to leave.
- In comment mode, click a block on the canvas. A pin goes on that spot, and a box opens for the comment. **Enter** sends, **Shift+Enter** adds a line.
- Pins stay on their spot of the block when the page scrolls, the layout changes or the canvas zooms. Comment mode shows the pins; normal editing shows none.
- Click a pin to open its thread: reply, resolve or reopen. Authors edit and delete their own comments. Deleting a thread deletes its replies.
- The panel lists the threads: open ones first, then resolved ones. **All**, **Open** and **Resolved** filter the list. Click a thread to select its block and scroll to it.
- A thread whose block was deleted stays in the panel, marked **Block deleted**. It opens in the panel.
- The top bar button shows the number of open threads.

Comments are not part of the layout. They never change the layout JSON, undo history, saves or publishing. The canvas does no comment work outside comment mode.

Data and access:

- Each comment is a document of the plugin's **Comments** collection (slug `builder-comments`): the page (`docCollection`, `docId`), the block (`blockId`), the pin (`x`, `y`, 0 to 1 inside the block's box), the text (`body`), the author, and for a thread its resolved state (`resolved`, `resolvedByName`, `resolvedAt`). A reply has `parent` set to its thread.
- People who may change the page may comment on it, reply, resolve and reopen. A hook checks this on every save, also over REST. Only the author changes the text or deletes a comment. Signed-in users read comments; set `comments.access.read` to restrict that.
- The editor reads and writes the collection over Payload's REST API. Each save or delete goes to the page's open editors as a `comments` event on the live channel (see [Multiplayer editing](#multiplayer-editing)). A reconnect loads the list again.
- `/admin/builder/<collection>/<id>?comment=<thread id>` opens the builder in comment mode with that thread open (`builderViewPath(admin, collection, id, { comment })`). The starter's "Open comments" dashboard widget links there.
- On by default. `websiteBuilder({ comments: false })` turns it off. Options: `comments: { slug?, access?, admin?, hooks? }`. The new collection needs a migration in production (`pnpm payload migrate:create`).

Not included yet: mentions and email notifications.
