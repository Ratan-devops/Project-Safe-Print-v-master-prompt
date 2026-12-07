# Project Safe — local prototype

Free local WhatsApp print mediator using Baileys, Node.js 24+, SQLite, PDF.js, pdf-lib and Sharp. No Firebase, MongoDB, paid API or plugin is required.

## Setup (Windows PowerShell)

### Current two-bot setup

Start from any PowerShell folder:

```powershell
npm.cmd --prefix "C:\Users\ADMIN\Desktop\Project safe gpt" run whatsapp
```

Open `http://localhost:5001/qr` (or the port printed by the launcher). Link the existing number in **Customer bot**, and a different number in **Shopkeeper bot**, using WhatsApp > Linked devices > Link a device for each account. The existing customer login stays in `auth/`; the shopkeeper login stays separately in `auth-shop/`. The page offers Log out, Generate new QR and Reconnect for each role. These controls only accept direct local requests with same-origin validation and a secret per-run action token. A public tunnel cannot operate them.

Stop both bots and the launcher's tunnel from another terminal:

```powershell
npm.cmd --prefix "C:\Users\ADMIN\Desktop\Project safe gpt" run stop
```

Ctrl+C in the original launcher terminal is also available. An older process must be stopped with Ctrl+C before starting this version. The stop command reads a private runtime token in `data/bot-runtime.json` and requests shutdown from this project's local server; it does not kill other Node.js processes.

Typed and QR-prefilled shop numbers use the same WhatsApp-registration check. Manually entered numbers ask for destination confirmation. A valid `SHOP <number>` message opens **Use saved defaults** or **Customize** directly, with the shop number visible. The check verifies WhatsApp registration only. Quick print sends a validated PDF immediately and waits for **Done adding photos** before sending a photo set. The shopkeeper bot dispatches the link and owns FT lookup. The customer gets the token and Print received / Terminate controls. Both bots must be connected using different account numbers before dispatch.

Customer drafts use Cancel. Active orders use Terminate with a confirmation. Type `/cancel` or `/stop` in the customer bot to clear the current draft or revoke the active order currently selected in chat. Menus with 1-3 options now send one native card containing the complete message body and its buttons. The separate numbered preface and generic Choose an option card are removed. Longer menus use single-choice polls, with a separate body only when it exceeds the poll-title limit. Native send failures fall back to a poll and then numbered text. URL cards likewise contain the full order details and link in one message, with ordinary-link fallback on rejection. Native attempts have a four-second deadline. Actual display depends on the receiving WhatsApp client.

For PC clients that cannot display native cards, send /text to switch that chat to plain numbered menus and ordinary links. Reply #1, #2, etc. Send /buttons to restore native controls. This preference is temporary for the chat, resets after the bot restarts or the conversation expires, and does not change other customers' menus. The working phone wrapper, action IDs, encryption, FT ownership checks and QR behavior are preserved. MENU_MODE=compatible remains available for poll-based operation.

The home menu has Print, Settings and FAQ. Active orders are under Settings. The file menu has PDF, Photos and Other files. DOCX/PPTX uploads receive Word/PowerPoint-specific PDF export guidance; automatic Office conversion is not installed. This version keeps document processing in the existing PDF/photo pipeline.

FT now produces a single link reply quoting the original shop notification, rather than sending another link and a follow-up menu. The original message reference is encrypted and saved only while the job is active. Termination/expiry clears it along with document access. Older orders created before this update may not have an original reference and receive an unquoted link.

The print viewer now supports authenticated PDF byte ranges, compressed/cacheable generic viewer assets, explicit loading progress, progressive page display and a mobile layout. Document responses remain no-store and every range request rechecks the active viewer session and expiry. PDF.js scripts/fonts can be cached; customer documents cannot. Rendering/printing still depends on document complexity, browser resources and the connection to the public tunnel.

The shopkeeper home menu has three options: Find token, Active orders and Generate shop QR. Send Help for guidance. The queue has eight orders per page with Previous/Next controls, so orders after the first ten are accessible. Shopkeepers can choose Generate shop QR on the shop bot. The QR opens `wa.me` for the customer bot with `SHOP <shop-number>` prefilled. Customers tap Send to open the print settings after the number check. QR generation requires the linked customer bot number; shop tokens remain scoped to the authenticated shop sender.

The sections below describe the original local prototype and additional operating details. FT now belongs to the shopkeeper bot, and Cancel/Terminate follow the distinctions above.

### Relink WhatsApp after logout

Stop any old Project Safe terminal with Ctrl+C, then run this single command from any PowerShell directory:

```powershell
npm.cmd --prefix "C:\Users\ADMIN\Desktop\Project safe gpt" run relink
```

This requests a fresh WhatsApp session and starts the free temporary HTTPS tunnel and bot. Open `http://localhost:5001/qr` (or the printed port if PORT is customized), then use WhatsApp > Linked devices > Link a device to scan the QR. Keep the terminal open. The command clears only the old login JSON files in `auth/`; documents, preferences and quotas in `data/` stay intact. It refuses to relink while a server is running on a project port. It runs directly with Node.js, without depending on PowerShell script-file execution policy.

If WhatsApp revokes a running session, the bot now clears that revoked login and requests another QR automatically. A new tunnel address replaces old public links; use a new order or FT lookup for an active job.

For an ordinary restart, use `npm.cmd run whatsapp`. This preserves a valid linked-device login. Use `npm.cmd run relink` only when you need a fresh QR. Both commands require the old bot to be stopped first.

If the bot seems silent, check `http://localhost:5001/qr` for connection status, incoming-message counts and the last processing issue. Test from a different WhatsApp account, since messages sent by the bot's own account are ignored. Send a fresh `ping` for a plain connectivity reply or `Hi` for the menu after linking; old messages are not replayed. Text shortcuts remain available as an emergency fallback. Counts record submitted replies, not confirmed phone delivery. Status diagnostics contain no document contents, phone numbers or access secrets.

### Shopkeeper links on other computers

`localhost` and `127.0.0.1` viewer links cannot work on the shopkeeper's device. Stop all old Project Safe server/bot terminals with Ctrl+C, then run:

```powershell
npm.cmd run public
```

This downloads Cloudflare's official `cloudflared` Windows x64 binary on first run, creates an accountless temporary HTTPS tunnel, sets `PUBLIC_BASE_URL` and starts the bot. Keep the terminal open. The local login page remains `http://127.0.0.1:5001/qr` unless PORT was customized. Remote requests to `/qr` are denied.

After switching to the public address, send a **new test order**, or have the intended shop send `FT <token>` for an unexpired active order. A previously sent localhost URL does not update itself. The temporary public hostname changes whenever the tunnel is recreated, so previous hostnames will stop working. This is a free testing setup, not permanent hosting. A public tunnel makes the viewer/API reachable through Cloudflare; document access still requires the secret link and expiry checks. Authentication/session files and login QR are never served publicly.

The launcher refuses to start when a server responds on the common project ports, to avoid multiple bots sharing one auth/database directory. If download or tunnel creation is blocked by the execution environment, run this command in your own PowerShell.

```powershell
npm.cmd ci --ignore-scripts
npm.cmd test
```

Start only the local viewer server:

```powershell
npm.cmd start
```

For WhatsApp, provide a public **HTTPS** address pointing to port 5000 of this computer. You can use a locally installed HTTPS tunnel for testing. No tunnel or hosting account is automatically provisioned. Never expose `auth/`, `data/` or the whole project directory. Only the HTTP application should be accessible.

```powershell
$env:PUBLIC_BASE_URL = 'https://YOUR-HTTPS-VIEWER-HOST'
npm.cmd run bot
```

The bot also starts the viewer server. Scan the login QR privately in the bot account's WhatsApp → Linked devices. Customers use the shop QR from Generate shop QR. Stop with Ctrl+C.

`PUBLIC_BASE_URL` must be a root URL without a subpath. `PORT` defaults to 5000 and `HOST` to 127.0.0.1. Only change HOST when needed by your hosting/tunnel configuration.

## First live test: required before pilot use

The native-flow button integration is **experimental and unverified on real devices**. It directly builds Baileys protobuf messages and wrappers; no third-party helper receives your login state. There is deliberately no claim that a successful send means a button rendered or the shop received it.

1. Send Hi from a consenting test customer. Verify Print / Settings / FAQ display as clickable buttons.
2. Verify Settings opens a selection list and language choices work in English, Hindi and Marathi. Copy counts and extended menus use selection lists.
3. Start a PDF order, enter the test shop number, confirm, upload a harmless document and Send.
4. Verify the shop receives a clickable Open & Print control and that the public HTTPS link actually works from another device.
5. Verify printing, copies/colour settings, two sessions, refresh, customer deletion, 30-second status checks and expiry.
6. Shop sends `FT 47` (using the actual token). Only that shop identity can retrieve that job. FT returns the same secret URL without resetting openings or expiry.

If the menu is dropped or buttons do not respond, button compatibility must be fixed for the tested account/client combination before building on that transport. No automatic switch to a paid API is implemented. Shop number entry, attaching documents and the FT command still require user input.

## Implemented rules

- Defaults English, B/W and A4; persistent customer preferences; Hindi/Marathi and A3/Legal options.
- Indian phone format validation and WhatsApp registration checks, with an extra confirmation for manually entered shop numbers.
- PDFs and JPEG/PNG images, 16 MiB per file, up to 20 images, 10 copies and 200 PDF pages. Images are combined in order into one PDF; originals are removed after conversion. Draft image files are encrypted while collected.
- Five successfully dispatched orders per canonical WhatsApp customer identity per India calendar day. A dispatch means the Baileys relay call completed, **not physical print success or confirmed delivery**. Failed dispatch consumes no allowance; deleting a submitted order does not refund it.
- Five-minute inactivity cleanup of drafts. Relevant incoming interaction extends the draft deadline; jobs in submission are excluded. Submitted orders last 15 minutes from successful dispatch.
- Random 10–999 collection tokens, unique among active jobs per shop. A token alone cannot unlock a document.
- Separate long access secret in the URL fragment. Two browser viewer sessions allowed; refresh reuses tab sessionStorage. Bearer links/sessions can be copied by their recipient: this is not strong device or shop authentication. Such authentication is deferred.
- Server-side expiry enforced on every request. Viewer checks status every 30 seconds and on reconnect/tab activation, blanks on connection loss, and has a local expiry timer. A background browser may delay checks; offline bytes cannot be recalled.
- Viewer attempts the print dialog once per tab, retains a Print now button, and displays requested settings. Browser printing cannot force printer, copy count, colour or paper settings. These must be checked in the system print dialog.
- Per-customer message queue, message-ID deduplication and stale-button rejection protect against ordinary duplicate actions.
- Abandoned/failed/cancelled/completed/expired server file rows are removed. SQLite secure_delete is enabled, but no claim of forensic physical disk erasure is made. A crash during dispatch fails the pending job closed instead of automatically resending it; customer may need a new upload.

## Data and privacy

`data/master.key` encrypts file contents and stored link secrets using AES-256-GCM. Protect this key and the machine; a compromised server can decrypt active documents. Customer identities are HMAC-derived before preferences and quota storage; shop destinations are stored for active jobs. Seen-message hashes expire after 24 hours. Terminal output must not be published. Baileys' underlying library logs are not a customer-visible audit trail.

`auth/` contains highly sensitive WhatsApp linked-device credentials. It must stay private, must never be uploaded or included in screenshots, and is excluded from source archives. Do not upload `data/`, either. Losing the master key makes its encrypted documents unreadable. Restart recovery preserves active deadlines/preferences/quotas; in-progress chat drafts restart from Home. Expired draft bytes are cleaned on startup.

Ended job metadata is retained for at most one hour after its expiry to explain revoked links, then removed. This is not permanent customer job history. Preferences persist until reset/removal; historical WhatsApp conversations remain in WhatsApp.

This is **not zero knowledge or screenshot-proof DRM**. Removing download UI, intercepting shortcuts and no-store responses only reduce accidental copies. Extensions, developer tools, screenshots, Save as PDF, OS spoolers and already queued physical jobs remain outside the website's control. A future native app requires its own threat model and tests.

## Still requires live verification / deferred

- Actual Baileys login, sending, receiving, button rendering and LID/phone identity mapping.
- Real Windows/macOS print-dialog and printer behaviour, PDF.js browser rendering and revocation visual QA.
- Public HTTPS tunnel/hosting; always-on free hosting is not guaranteed.
- Strong viewer shop authentication, native app protections, Word conversion, payments and printer status integration.
- Resource isolation of conversion workers for public deployment; the current single-process prototype should use harmless test files only until that hardening is complete.

No WhatsApp messages are sent merely by installing or running tests. Linking and starting `npm run bot` enables responses and order dispatch for incoming conversations.


## November 12 security and reliability review

AES-256-GCM encrypted records now use a versioned envelope, a separate HKDF-derived encryption key, and authenticated file/order context. Ciphertext cannot be moved to another file/owner or order destination without authentication failing. Older authenticated records migrate transactionally at startup; the existing master.key is retained. The v2 storage format cannot be opened by earlier source versions, so keep a stopped-server backup of the database and matching key before upgrading or rolling back. Keep safe.sqlite and its matching master.key together. Startup refuses to create a replacement key for an existing database and verifies stored encrypted records. No encryption key or login credentials belong in the shared source ZIP.

Production entrypoints use one data/engine.lock per workspace, preventing a second worker from sharing SQLite and WhatsApp sessions even on another port. A verified dead process lock can be recovered. Relink clears customer credentials only after this lock is acquired. Pending dispatches reserve daily allowance, and a file cannot back two active orders.

Photo decoding is serialized with at most 16 waiting operations. JPEG/PNG input remains limited to 16 MB and 30 million pixels; normalized photos total at most 32 MB per draft, 20 photos, and the final PDF at most 16 MB. Images normalize once, and changing file type removes the old draft bytes. PDF rebuilding flattens existing filled form appearances, then strips document-level scripts/attachments plus page annotations/actions. This deliberately removes clickable links, comments and interactive widgets. Forms without usable saved appearances must be exported as a flattened PDF before sending. Rebuilding is not an antivirus or full PDF sanitization guarantee. Untrusted parsers still run in the bot process; isolated conversion and upstream request/connection limits remain production hardening work.

Viewer inputs require exact IDs, secrets and session shapes; private paths are not served. Document requests recheck the authenticated active job and file owner. HTTP requests have finite header/body timeouts. Admin operations remain local-only with origin and per-run token checks.

The viewer link is a bearer credential: anyone receiving a forwarded valid link can consume an available opening. The two-opening limit counts browser sessions, not authenticated people or physical devices. Encryption at rest does not hide a document from a host administrator with the key, an authorized viewer, screenshots, saved copies or printer spool files. Deletion revokes server access and removes application rows; it does not promise forensic erasure from disks/backups or WhatsApp. A registration check confirms the shop number is on WhatsApp, not ownership of a printing business. DOCX/PPTX automatic conversion remains unavailable; users receive format-specific export-to-PDF instructions.


## Clickable controls after the earlier 5:08 PM discussion

The earlier integration proposal named quick_reply (bot actions), single_select (longer lists) and cta_url (open a web link). The current customer and shop menus already route quick-reply action IDs back into the correct conversation and reject stale choices. Default menus keep an ordinary numbered message visible and add three native quick replies where applicable; larger menus retain compatible single-choice polls. Experimental native mode also supports a native list payload. These controls are attempts through Baileys and actual rendering must be checked on the receiving phone.

Default shop notifications and FT replies now also attempt one Open & Print URL button after the ordinary clickable document link. If the button is rejected or stalls, the original link remains available and is not sent again. The stored FT quote reference remains the original visible notification. MENU_MODE=compatible explicitly disables native URL cards. Native-first mode also falls back to an ordinary quoted link when its URL card fails. This update does not change QR generation or login controls.

Not available or not guaranteed in this prototype: universal native-button rendering; custom WhatsApp button colours/fonts; automatic DOCX/PPTX conversion; verified shop business ownership; physical-printer completion detection; preventing screenshots, downloaded copies or spool files; genuine device-bound viewer authentication. QR enhancements are deferred, not technically ruled out. These are separate from encryption at rest, order expiry and shop-scoped FT, which are already implemented.


## Current native-button format (user-provided reference)

The active implementation now follows the user's supplied viewOnceMessage reference for quick replies, native lists and URL cards. Inside the wrapper it includes messageContextInfo with deviceListMetadata and deviceListMetadataVersion=2, then interactiveMessage with body, footer and nativeFlowMessage. Relay options contain biz > interactive(type=native_flow,v=1) > native_flow(v=9,name=mixed), without the previous extra bot node. This replaces the earlier documentWithCaptionMessage implementation. Quote context and sender-based message IDs are preserved. No helper package or Baileys fork is installed. The view-once wrapper is a protocol envelope, not an added document-access restriction.

The local status page identifies the revised build as view-once-v2 and distinguishes submitted cards, failed button sends and incoming button replies. Responses are normalized before parsing; malformed JSON and non-string IDs are ignored. Print, Settings and FAQ keep the session-specific nonce in their IDs so old menus cannot trigger current actions. Submission alone remains insufficient proof that a recipient saw the buttons. Code/serialization and mocked workflow tests run locally. A local live-status request from this execution environment was blocked with EACCES, so the running bot could not be inspected or restarted here. Restart from PowerShell to load these edits, then send a fresh Hi from a different WhatsApp account. Check Settings, FAQ and the shop's Open & Print button on the receiving phone.

If WhatsApp accepts the send but hides native cards, use the alternate tappable poll transport. Stop the current bot with Ctrl+C, then run:

```powershell
$env:MENU_MODE = 'compatible'
npm.cmd --prefix "C:\Users\ADMIN\Desktop\Project safe gpt" run whatsapp
```

To retry native buttons later, stop the bot, set `$env:MENU_MODE = 'auto'`, and run the same start command. No relinking is required for this code update. QR generation/login behavior is unchanged.
