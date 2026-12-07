# Project Safe — code, functionality and security review

Reviewed 12 November 2026. Changes are in the local source and updated source ZIP. A running older process must be restarted to load them. No customer messages were sent during this review, and the live document database was not opened or migrated by the tests.

## What was wrong and what changed

| Finding | Correction | Evidence |
|---|---|---|
| The default menu mode bypassed the requested native buttons. | Restored the earlier view-once native-flow wrapper for menus with 1–3 options. Print / Settings / FAQ and PDF / Photos / Other files use three quick replies. | Native payload and full mocked BotClient → button response → Print flow tests. |
| Native outbound messages were unavailable to Baileys' message retry callback. | Added an in-memory retry cache scoped to the destination chat and its phone/LID aliases, limited to 2,048 messages and 20 minutes. Logout/stop clears it. | Correct chat can retry; another chat cannot; expiry and stop remove access. |
| The shopkeeper home had four choices, and the queue silently showed only its first ten orders. | Home now has Find token / Active orders / Generate shop QR. Help is available by typing Help. Added queue pages with eight orders, Previous and Next. | A 12-order queue test reaches and opens an order on page two. |
| AES-GCM authenticated the ciphertext, but did not bind it to the file owner or order context. | Added versioned encrypted envelopes, an HKDF-derived encryption key and authenticated record context. File IDs/owners and order IDs/customers/shops/file references are bound to their encrypted bytes. | Changed owners, swapped ciphertext, modified file pointers and changed destinations fail authentication. |
| A missing master key could be silently replaced even when a database existed. | Startup refuses to replace a missing key for an existing database. It verifies encrypted records before recovering or cleaning up orders. Existing legacy records migrate transactionally with the original key. | Missing/wrong keys fail; legacy documents, links and quoted notices migrate and reopen correctly. |
| A second worker on another port could share authentication and document storage. | Added one process lock per data directory. Production bot/server entrypoints enforce it. Relink obtains the lock before clearing customer login files. | Second worker is refused; a verified dead process lock can be recovered. |
| Concurrent pending dispatches did not reserve daily allowance; the same file could be assigned twice through Store calls. | Pending jobs now reserve allowance; activation rechecks the limit. A file cannot back two active or pending orders. | Five pending jobs block a sixth; failed dispatch releases the reservation; duplicate file assignment is rejected. |
| Changing the selected file type could leave encrypted draft images behind. Photos were also decoded twice. | Switching file type clears the old draft. Photos normalize once and stay encrypted while waiting for Done. Native image decoding is serialized with a bounded waiting queue. | Draft-switch cleanup and multi-photo quick-print tests pass. |
| During the photo rework, decrypted small JPEG buffers exposed a PDF-library buffer-offset problem. | Copy the exact JPEG bytes into a standalone Uint8Array before embedding. | Small decrypted pooled JPEGs produce a valid two-page PDF; quick photo dispatch passes. |
| Copied PDF pages could retain annotations and page actions. | Flatten existing filled form appearances, then remove page annotations/actions while rebuilding the PDF. Document-level scripts and attachments are omitted. | JavaScript/actions/annotations are removed; a filled form retains its appearance. |
| Viewer APIs accepted loosely shaped values before reaching database/crypto calls. | Require exact ID, secret and session types/lengths. Document reads also check the owning customer. URL parsing failures are caught; header/body timeouts are finite. | Malformed secrets, oversized bodies, foreign sessions and private paths are rejected. |
| The active-order list could retain a previously selected order in session state. | Selecting the order list clears the previous selection. Termination continues to require an explicit active order and confirmation. | Existing ownership and termination tests pass; list state now has no selected order. |

## Feature checks

| Area | Result / practical meaning |
|---|---|
| Multiple customers | Yes. Per-customer work queues keep conversations independent and serialize duplicate actions within a customer chat. A slow upload test does not block another customer's conversation. This is not a load-capacity benchmark. |
| Buttons | Menus with 1–3 options attempt the requested stacked native quick replies. Larger menus use single-choice polls. Native API failures fall back to a poll, then numbered text. A successful WhatsApp relay does not prove the phone rendered it; that still needs confirmation on the linked accounts. |
| Bot response and spam protection | Tests cover login-history replays, repeated IDs, outgoing echoes, service-bot messages, expired menus and forged/foreign poll votes. Own-account messages are ignored; test with another WhatsApp account. |
| Shop number | Typed and QR-prefilled numbers follow the same WhatsApp registration check and destination confirmation. Registration does not verify business ownership. |
| Quick print | Valid PDFs submit using saved defaults after shop confirmation. Photos wait for Done, combine in order and then submit. Offline shop/viewer checks preserve or fail the draft without consuming successful-order allowance. |
| File selection | PDF, Photos and Other files remain the three choices. Word and PowerPoint receive specific export-to-PDF instructions. Automatic DOCX/PPTX conversion is not installed. |
| FT token lookup | Shop-scoped lookup returns the same active order link, quoting the original encrypted notification where available. It does not send a second menu or extend expiry. |
| Shop QR | Produces a QR opening the customer bot with the shop number prefilled. The customer still taps Send and confirms the destination. |
| Cancel / Terminate | Cancel clears an unfinished draft. Terminate ends a submitted order after confirmation. Print received also deletes the server document and disables the link. |
| Login controls | Independent customer/shop logout, regenerate and reconnect. Tests reject public tunnel access, forged tokens, wrong roles and cross-origin actions. |
| Encryption / decryption | Document bytes, stored link secrets and original-notification records are encrypted at rest. Authenticated decryption occurs for authorized viewer reads. HMAC customer identifiers remain stable across the storage migration. |
| Expiry / revocation | Draft files expire after five inactive minutes; submitted orders last fifteen minutes. Termination, completion and expiry remove document rows and disable existing viewer access. |
| Opening limit | Two browser sessions per link; refreshing the same session is allowed. This is not authentication of two physical devices or people. |
| Viewer | Authenticated byte ranges, compressed generic viewer assets, progressive page previews, print controls, responsive layout, offline hiding and revocation clearing were exercised. Document responses are no-store. |

## Verification results

- `npm.cmd test`: **61 passed, 0 failed, 0 skipped**. Includes real loopback HTTP requests and mocked WhatsApp transport.
- `npm.cmd audit --omit=dev --json`: **0 known vulnerabilities reported** for the installed dependency tree on this date. This is a dependency advisory check, not a security certification.
- Desktop/mobile browser check: real PDF.js rendered a synthetic three-page PDF; automatic printing occurred once per session; refresh, offline hiding and revocation passed. Initial readiness was about 1.2 seconds on this synthetic local fixture. Actual public-tunnel/document performance was not measured.
- Login browser check: both panels, shop-only regeneration, Content Security Policy and mobile layout passed with synthetic data.
- No real WhatsApp button delivery, physical printing, public-network penetration test, antivirus scan or production load test was performed.

## Limits that remain

1. Native buttons use the Baileys/WhatsApp protocol and can be hidden by a phone/client despite the relay succeeding. `MENU_MODE=compatible` remains an explicit fallback. The reviewed payload restores the earlier wrapper, but an exact historical “yesterday's second-last version” source comparison was not available in this review.
2. A viewer URL is a bearer credential. Someone receiving a forwarded valid URL can use an available opening. Shop-account authentication or device binding for the browser would be a separate improvement.
3. Encryption at rest cannot hide a document from an authorized viewer or a server administrator who has the key. Screenshots, saved copies, browser print dialogs and printer spool files are outside server revocation.
4. Application deletion does not promise forensic erasure from disk, backups, WhatsApp or a printer. Uploaded personal information inside the document remains visible to whoever prints it.
5. PDF rebuilding reduces active content; it is not a complete malware sanitizer. Interactive links/comments/widgets are intentionally removed. Forms without usable saved appearances must first be exported as a flattened PDF. Conversion and PDF parsing still run in the bot process; process isolation, abusive-traffic limits and production resource/load testing remain work.
6. Very large or complex PDFs can still take substantial browser memory or rendering time. A temporary tunnel's availability and address can change. DOCX/PPTX direct conversion remains unavailable.
7. The new encrypted format requires this updated source. Earlier source versions cannot open v2 records. Keep a stopped-server backup of the database and matching master key before upgrade/rollback; never share them in the source ZIP.

## Run and stop

Stop the current instance, then start the updated bot:

```powershell
npm.cmd --prefix "C:\Users\ADMIN\Desktop\Project safe gpt" run stop
npm.cmd --prefix "C:\Users\ADMIN\Desktop\Project safe gpt" run whatsapp
```

If an old process does not support the stop command, press Ctrl+C in its original terminal. Connect at http://localhost:5001/qr and link the two different bot accounts. From a third account, send Hi and check Print / Settings / FAQ, then Print → shop number → Continue → Customize → PDF / Photos / Other files. The terminal must remain running.
