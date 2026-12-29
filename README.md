**English** | [简体中文](README.zh-CN.md)

# My Email · dsh-my-email

> Turn your personal mailbox into an AI inbox inside DeepSeek Harness: a complete, restrained email client plus AI triage and drafting with visible evidence.  
> Target host: DSH `0.4.0-rc.1` and above · Plugin name: `dsh-my-email` · Version: `0.1.0`

![Inbox](docs/screenshots/inbox.png)

## What it is

**My Email** (`我的邮件`) is a personal email workspace installed in the DSH left sidebar. Click the “我的邮件” icon to enter; the email app's own navigation, AI judgments, and writing all stay inside the workspace without crowding DSH's conversation list. When the DSH host sidebar is collapsed, an icon-only sidebar toggle appears to the left of the “我的邮件” brand in the email sidebar: click it to expand the host sidebar again. It hides automatically when the host sidebar is visible, so it never duplicates DSH's own button.

The in-app interface is currently Chinese-only; Chinese labels are shown alongside English translations where useful.

It is, first and foremost, a serious email client:

- Multiple mailbox accounts: QQ Mail, 163, 126, Gmail, Outlook, iCloud, Tencent Enterprise Mail, and custom IMAP/SMTP.
- Thread grouping, inbox, sent, drafts, archive, trash, starred, labels, unread and reply states.
- Local SQLite storage and full-text search; read synced mail even when offline.
- Compose, reply, reply all, and forward; auto-saved drafts; explicit confirmation before sending.
- Reversible actions and quick undo: archive, delete, star, read/unread, labels, and “Today's Focus” triage all have an undo entry.

And then there is AI:

- **AI summaries**: each thread leads with a one-sentence conclusion, followed by key points; every quote links back to the original message for verification.
- **Smart views**: `Today's Focus` (`今日聚焦`), `Waiting for My Reply` (`待我回复`), and the labels “Needs Action / FYI / Can Wait / Undecided” (`需处理 / 仅通知 / 可稍后 / 未确定`).
- **To-dos and reply suggestions**: extract action items, deadlines (which must be grounded in the original text), and reply state; when confidence is low, it prefers not to judge at all.
- **AI drafting**: draft replies, reply-alls, forwards, and new messages with thread context. Clicking “Let AI write my reply” (`让 AI 帮我写回复`) first opens a reply draft prefilled with recipients and subject plus the AI panel; it does **not** generate anything automatically. The model is only called after you confirm the intent and tone and click “Generate draft” (`生成草稿`). You can always edit or regenerate, and AI never sends directly.
- **Natural-language search**: for example, “finance emails from last week that I haven't replied to yet” is translated by the model into structured filters; without a model it falls back to local search automatically.
- **DSH Agent collaboration**: ask DSH in conversation to search, read, summarize, draft, or organize email, using the same business logic and the same local data.

If no DSH model is configured, email remains fully usable for reading, search, manual triage, and writing drafts; AI entry points honestly report unavailability instead of pretending to generate content.

## Screenshots

| First launch | Reading and AI summary |
| --- | --- |
| ![First launch](docs/screenshots/onboarding.png) | ![Reading and AI summary](docs/screenshots/reader.png) |

| Compose and AI drafting | Settings |
| --- | --- |
| ![Compose and AI drafting](docs/screenshots/compose-ai.png) | ![Settings](docs/screenshots/settings.png) |

| Natural-language search | AI summary · expanded full analysis |
| --- | --- |
| ![Natural-language search](docs/screenshots/search.png) | ![AI summary · expanded full analysis](docs/screenshots/reader-expanded.png) |

| Sidebar restore entry when the host sidebar is collapsed | Inbox (host sidebar expanded) |
| --- | --- |
| ![Sidebar restore entry when the host sidebar is collapsed](docs/screenshots/sidebar-collapsed.png) | ![Inbox](docs/screenshots/inbox.png) |

| Dark mode · Inbox | Dark mode · Reading and AI summary |
| --- | --- |
| ![Dark mode inbox](docs/screenshots/inbox-dark.png) | ![Dark mode reading and AI summary](docs/screenshots/reader-dark.png) |

> Screenshots come from the demo mailbox in the local UI verification environment; times, messages, and AI results are all demo data.

The redesigned interface uses the “Spark Clear Sky” (`Spark 晴空`) visual direction: a very light sky-blue canvas under pure white cards, with the sidebar, message list, and top bar separated by pale blue-white and translucent glass layers. The only action color is electric cobalt blue; primary buttons, search, and unread dots carry a restrained sky-blue glow, while the AI summary card and AI badge add a touch of warm apricot to a blue-white gradient, making the page bright, light, and focused. On the left, smart views, folders, and labels are quick to switch between; in the middle is a calm message list, where each message is a 16px-radius white card with a 1px pale-blue border and 8px gaps, and unread rows carry only a faint blue tint; on the right, the AI summary sits before the message body. By default the AI card shows only a one-sentence conclusion, next steps, and key-point briefs; click “Expand full analysis” (`展开完整分析`) to see two-column details grounded in source quotes, so long summaries do not push the email itself out of view. Checkboxes and inline quick actions appear only on hover or in bulk mode; onboarding, compose, and settings dialogs share the same large radii, sans-serif display weights, and focus styles. Narrow screens collapse into single-page switching, dark mode switches to a deep-space blue base with light sky-blue accents, and `prefers-reduced-motion` is respected.

## Quick start

### Requirements

- DeepSeek Harness `0.4.0-rc.1` or later.
- Node.js `22.5+` (uses the built-in `node:sqlite`); DSH's bundled Node runtime already satisfies this. `npm test` automatically prefers `DSH_NODE_EXECUTABLE`, avoiding an older system Node that lacks `node:sqlite`.
- No native compilation, no separate mail server, and no plugin-owned cloud.

### Install and enable

From the local development directory:

```bash
cd /Users/4paradigm/Documents/idsh/dsh-my-email
npm install
npm run build        # generate client.js
npm run check        # Host syntax checks + client rebuild
npm test             # formal test suite
```

Then install the local directory `/Users/4paradigm/Documents/idsh/dsh-my-email` through DSH's plugin manager and enable it. **On this machine, the `desktop` profile is already installed and enabled via a link**, and the sidebar entry, main panel, and Agent tools are registered in the running DSH. After changing source files, run `npm run build` again and refresh the DSH page to load the new client.

> The Host part of `dsh-my-email` runs directly as ESM; the client source is React JSX bundled into `client.js` by `esbuild`, with no other build chain. `client.js` is generated output — rebuild it after editing `src/`.

### First launch

1. Click “我的邮件” (My Email) in the DSH left sidebar.
2. With completely fresh data, you first see onboarding: to try it out, click “先体验演示邮箱” (Try the demo mailbox) — everything runs on local demo data, **does not connect to the network, and does not send email**. If the data already contains a demo account, opening the app goes straight to the inbox.
3. To connect a real mailbox, click the account menu in the top-right → “添加邮箱账户” (Add email account) (or delete the demo account and return to onboarding), choose a provider, and enter the email address and an **authorization code / app-specific password** (not your web login password), then follow the wizard through verification and the first sync.
4. AI auto-triage is off by default. When needed, go to “设置 → AI 与隐私” (Settings → AI & Privacy) in the lower-left and choose “跟随 DSH 当前默认模型” (Follow DSH's current default model) or a specific model; before configuring this for the first time, DSH needs an available model provider.

## Usage

### Mailbox accounts

- Multiple mailboxes can be connected at once; switch accounts from the top-left, or manage them through “添加邮箱账户” (Add email account).
- Built-in provider presets fill in IMAP/SMTP servers and ports: QQ, 163, 126, Gmail, Outlook, iCloud, Tencent Enterprise Mail; choose “自定义” (Custom) for other providers.
- **QQ / 163 / 126 / Enterprise Mail**: enable IMAP/SMTP in the web settings first and generate an authorization code.  
  **Gmail**: usually requires two-step verification and an app-specific password.  
  **Outlook / Microsoft 365**: some accounts require OAuth; currently only app-password or basic-auth-capable accounts are supported. Check the account's security policy if connection fails.  
  **iCloud**: use an app-specific password for your Apple ID.
- Authorization codes are written only to DSH's credential store and never enter SQLite, logs, exported data, or the frontend; the UI only shows whether one has been saved.
- Sync pulls the latest 90 days of Inbox and Sent by default (the sync window and auto-sync interval can be adjusted in Settings). Each folder pulls at most 150 messages per sync; raw messages are capped at 25 MB each, and individual attachments at 15 MB.
- The first sync and subsequent incremental syncs show progress and results in the UI; when remote deletions or changes fall outside the local sync window, sync is best-effort only.

### Views and triage

- **Restore the DSH sidebar**: after collapsing the sidebar with DSH's top-left button, an icon-only sidebar toggle appears to the left of the “我的邮件” logo in the email sidebar; click it to expand the host sidebar again. It hides automatically while the host sidebar is expanded, so it never duplicates DSH's own top-left button. The same entry works during onboarding, loading, and error states. The brand row in the narrow-screen drawer follows the same rule. Host shortcuts also work (desktop `⌘B` / `Ctrl+B`; web `⌘⌥B` / `Ctrl+Alt+B` depending on platform). Clicking is still handled by DSH's layout service; the plugin only reads the `data-sidebar-collapsed` attribute on the host layout root to decide visibility and does not modify host DOM.
- **Today's Focus**: prioritizes conversations marked by AI or by you as “Needs Action / Can Wait”, plus messages that need a reply.
- **Waiting for My Reply**: conversations AI judged to need your reply, not manually overridden; you can override this in the reader with “Needs Reply”.
- **Labels**: create labels, choose colors, and tag messages; AI results can be overridden by your manual judgment, and overrides serve as user-intent input for later analysis.
- **Triage actions**: archive, delete (moves to Trash, never permanent), star, mark read/unread, add labels, and set focus state. Supported on desktop and narrow screens; bulk actions cover at most 20 conversations.
- **15-second undo**: after a triage action completes, the toast offers “Undo”; undo batches are kept locally for 24 hours and can be recovered from “最近操作” (Recent activity) in the sidebar or via the Agent's `mail_undo` (provided the server state is still reversible).

### AI and privacy

- With “自动整理新邮件” (Auto-triage new mail) enabled, new inbox conversations enter the analysis queue locally or during sync; existing conversations can also be analyzed from the reader by clicking “立即分析” (Analyze now).
- Summaries, categories, to-dos, reply judgments, and quotes are saved together; re-analysis refreshes the current result while preserving the analysis time and prompt version, and manual corrections keep a correction record instead of silently overwriting your judgment.
- With auto-triage off (the default), no model is called; only local heuristics run (such as bulk subscription detection and known local verification-code/login-notification rules).
- Only text from the selected conversation that needs analysis is sent to your chosen model provider; the plugin has no server of its own and does not upload email anywhere else.
- Model output is parsed as strict JSON and structurally validated; quotes must be locatable in the source. When confidence is below threshold, a deadline cannot be grounded, or your last message was a reply, it will not fabricate a “Needs Reply” or deadline.
- Auto-analysis skips demo accounts; AI results for demo accounts are also local demo data.
- Reply and Reply All prefill recipients (Reply All also fills CC), and Forward adds the subject prefix; clicking “Let AI write my reply” opens the same prefilled draft with the AI panel expanded, and drafting only starts after you click “Generate draft” or “Generate and insert into body”.
- After AI generates a draft, the draft area marks it “AI 起草” (AI-drafted); sending is still done by you clicking Send in the compose window and confirming.

### In DSH conversations

The Agent does not use a separate dataset; it shares the same `MailService`, SQLite database, and credential store as the UI. You can simply say:

- “Check today's emails and tell me what needs attention.”
- “Find the emails Wang Min sent last week about the budget, and summarize the points of disagreement.”
- “Draft a reply based on this email, but don't send it yet.”
- “Mark all GitHub subscription emails as read, then tell me what changed.”

| Tool | Purpose | Changes mailbox? |
| --- | --- | --- |
| `mail_search` | Search or list conversations across accounts; filter by unread, sender, time, view, or label | No |
| `mail_read_thread` | Read a conversation's body, participants, attachment metadata, and AI results; **does not** mark it read | No |
| `mail_focus` | Return Today's Focus, conversations awaiting your reply, summaries, and to-dos | No |
| `mail_draft` | Create, update, or AI-generate reply/forward/new-message drafts; **never sends** | Local drafts only |
| `mail_organize` | Reversible actions such as archive, unarchive, delete, restore, star, read state, labels, and focus state | Yes; every call requires user approval, up to 20 conversations |
| `mail_undo` | Undo the most recent triage batch, or a batch within 24 hours by batchId | Yes; restores local state and best-effort server state |

Safety boundaries:

- `mail_draft` never sends email; the Agent has no send tool. Sending can only be completed by you with confirmation in the My Email UI.
- `mail_organize` triggers DSH approval before execution; if approval is denied or cancelled, nothing runs. Environments without approval capability refuse to execute.
- There is no permanent delete; `trash` only moves to Trash; `mail_organize` and UI actions share the same undo batch.
- Demo accounts cannot send or access real IMAP/SMTP networks; all demo triage and drafts stay in local demo data.
- For real accounts, sending first delivers via SMTP, and only then writes to the local Sent folder and attempts to append to the server's “Sent”; delivery failure reports an explicit error and keeps the draft, while a failed server append keeps the local Sent copy and returns a warning.

## Architecture

```
┌──────────────── DSH Host process ──────────────┐
│  index.js  apply(ctx)                          │
│    ├─ MailService ── SQLite (mail.db, FTS5)    │
│    │    ├─ IMAP sync (imapflow)                │
│    │    ├─ SMTP send (nodemailer)              │
│    │    ├─ AI (ctx.llm, JSON validation+rules) │
│    │    └─ undo / labels / settings / demo     │
│    ├─ HTTP prefix  /dsh-my-email/api/*         │
│    ├─ 6 Agent tools + approval hooks           │
│    └─ DSH credentials store                    │
├────────────────────────────────────────────────┤
│  client.js (React, esbuild)                    │
│    ├─ sidebar.panellist → “My Email” entry     │
│    └─ main key=dsh-my-email → 3-pane workspace │
└────────────────────────────────────────────────┘
```

### Layout

| Path | Description |
| --- | --- |
| `index.js` | Host plugin entry: registers lifecycle, HTTP routes, Agent tools, and approval |
| `lib/service.js` | Business service: accounts, sync, reading, AI queue, triage and undo, sending, settings |
| `lib/store.js` | SQLite schema and queries; FTS5 trigram index with automatic LIKE fallback for short Chinese terms |
| `lib/imap.js` | IMAP connection validation, folder parsing, incremental sync, and remote state actions |
| `lib/smtp.js` | RFC 822 assembly, SMTP delivery, Sent-folder append |
| `lib/ai.js` | Model selection, streaming text collection, prompts for summary/triage/draft/search, and strict validation |
| `lib/demo.js` | 8 demo conversations and a demo draft with stable IDs, repeatable initialization |
| `lib/http.js` | JSON API under `/dsh-my-email/api`, unified error envelope `{ok:false, code, message}` |
| `lib/tools.js` | 6 Agent tools, output formatting, and the pre-approval hook for `mail_organize` |
| `lib/util.js` | Pure helpers: HTML sanitization, body extraction, URL safety, dates, and hashing |
| `src/` | React client source (`App.jsx`, `Sidebar.jsx`, `ThreadList.jsx`, `Reader.jsx`, `ComposeModal.jsx`, etc.) |
| `src/styles.css` | All UI styles; uses the “Spark Clear Sky” visual system scoped to the plugin, with dark-mode and narrow-screen adaptations |
| `client.js` | DSH client module generated by `npm run build`; do not edit by hand |
| `test/core.test.js` | 9 core tests: storage, undo, drafts, labels, search, settings, HTTP API, AI validation |
| `DESIGN.md` | Product and technical design baseline (in Chinese; includes implementation notes and known differences from the baseline) |
| `README.zh-CN.md` | Chinese version of this README |
| `docs/screenshots/` | UI verification screenshots |

### Data and configuration

- The database lives at `$DSH_HOME/data/dsh-my-email/mail.db` by default (on this machine, `~/.dsh/data/dsh-my-email/mail.db`); override it with the plugin config `dataDir`.
- SQLite stores non-sensitive account configuration, folder mappings, thread/message bodies and attachment metadata, AI results and corrections, drafts, undo batches, settings, and call statistics.
- Mailbox authorization codes live in the DSH credential store (referenced per account under the `dsh-my-email` scope) and are never written to the database.
- The client talks to the Host through the same-origin `/dsh-my-email/api`; routes are protected by host authentication and no port is exposed externally.
- To preserve the DSH host's unified theme, the client injects no global styles; every selector is scoped under `.me-app` / `.me-*`.

### Plugin interface

- Sidebar entry: `sidebar.panellist` slot, id/order `30`; main panel: `main` keyed slot, key `dsh-my-email`.
- The sidebar restore entry is driven by the client's `ctx.layout.toggleSidebar()`: client `inject = ['slots', 'layout']`, and the manifest's `dsh.client.inject` declares `@deepseek-ai/dsh-client-ui-layout`. Because the layout service does not expose sidebar visibility, the plugin only reads the `data-sidebar-collapsed` attribute on the host layout root to decide when to show the entry (left of the “我的邮件” brand, visible only when the host sidebar is collapsed); it does not modify host DOM or store host sidebar state in project data.
- Host `inject = ['webServer', 'tools', 'credentials']`; if the credentials service is unavailable, real account connections are rejected with a clear error instead of falling back to plaintext storage.
- The in-app UI is currently Chinese-only (including the plugin display metadata under `locale/`); the sidebar entry is named “我的邮件”.

## Development and verification

```bash
npm run build      # rebuild client.js
npm run check      # Host syntax checks + build
npm test           # run tests using DSH's bundled Node runtime
```

Verification completed for this release:

- `npm test`: **9 passed / 0 failed**, covering demo data, unread/read, archive/star and undo, draft idempotency and pre-send validation, settings validation, local search fallback, HTTP API error envelope, and AI output validation helpers.
- `npm run check`: passed; the client rebuild succeeded.
- On the running DSH `0.4.0-rc.1`, host checks confirmed:
  - `sidebar.panellist` registered `{ id: "dsh-my-email", order: 30, active: true }`;
  - `main` registered key `dsh-my-email`, `active: true`;
  - all 6 `mail_*` tools appear in the host tool list.
- The standalone UI verification environment (real React client + Host HTTP API + demo mailbox) verified: onboarding, inbox, reading with AI summary collapse/expand, compose and AI drafting panel, settings, account management, add-account form, search, bulk selection, archive and undo, plus the 390×844 mobile single-page layout and dark mode. When the host sidebar is collapsed, an icon-only restore button appears left of the “我的邮件” brand; when the host sidebar is visible there is no duplicate button; clicking the restore icon triggers the host toggle callback and then hides the icon, and the icon reappears after collapsing the sidebar again. Onboarding (1440px desktop and 390px narrow), the 980px narrow-desktop inbox, and the 390px mobile drawer were all checked. After the 2026-12-29 full “Spark Clear Sky” reskin, onboarding, light/dark inbox, light/dark reading and AI summary, expanded full analysis, reply AI drafting panel, settings, search, draft list, label popover, 980px narrow desktop, and 390×844 mobile were re-walked; disabled buttons, draft-row labels, and list/reader theming consistency were checked. Final 1440×900 desktop screenshots (8 light + 2 dark) are saved in `docs/screenshots/`.
- Color verification (Spark Clear Sky): light primary `#205eff` on white 5.11:1; hover primary `#174fe0` with white text 6.50:1; body `#101e3c` on white 16.50:1; secondary `#46587a` on white 7.15:1; muted `#5b6c8c` on sidebar `#fbfdff` 5.19:1 and on canvas `#f2f7ff` 4.92:1; warm apricot `#b45309` on white 5.02:1; error/success/info on white 4.82–5.02:1; dark primary `#7fb6ff` on base `#0b1324` 8.86:1; button text `#06152e` on `#7fb6ff` 8.69:1 and on action color `#4d91ff` 5.90:1; muted `#93a5c4` on base 7.43:1 and on panel `#121c31` 6.81:1; 7 label colors and 6 account colors with white text 4.58–5.67:1. No horizontal overflow at desktop 1440×900, 980×800, or mobile 390×844.
- Real mailbox providers and real models have not yet been tested end-to-end on this machine (no usable model or real mailbox authorization code is configured here). IMAP/SMTP and model call chains are implemented and covered by local tests, but for the first real-account connection it is still recommended to start with a test mailbox or the smallest sync window and watch the connection diagnostics returned by the UI.

### Known limitations

- **No OAuth flow**: Gmail / Outlook and others use app-specific passwords or basic auth only; OAuth-only accounts cannot connect yet.
- **No push**: sync runs when the page opens, on a configurable interval, and on manual refresh; this is not IMAP IDLE real-time push.
- **Chinese-only UI**: there is no English UI in the current release; if DSH is set to English, the mail workspace still shows Chinese copy.
- **Sync scope**: only Inbox and Sent are synced by default; Archive/Trash/Drafts are manageable locally; bulk operations on remote folders depend on provider support.
- **Attachments**: metadata, download, and inline images are supported; inline preview of large attachments and AI understanding of attachments are not yet supported.
- **Rules and automation**: beyond AI triage and manual labels, there are no user-defined filters, inbox rules, or auto-replies yet.
- **Search**: 1–2 character Chinese keywords fall back to LIKE; cross-folder search covers locally synced data.
- **No recall after sending**: once sent, you can only send a follow-up; what is reversible is inbox triage and local state.
- **AI usage**: Settings shows today's call count, failure count, and pending-analysis count to observe cost; this does not replace DSH's own billing statistics.

## Design documentation

See [DESIGN.md](DESIGN.md) for the full product rationale, information architecture, interaction flows, AI output contract, and safety boundaries (the document is currently written in Chinese). The main differences between the implementation and the design baseline are summarized under “实现说明” (Implementation notes) at the top of that document; the current scope and verification record are captured in this README and its [Chinese version](README.zh-CN.md).

## License

[MIT](LICENSE)
