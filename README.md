# SketchSpark

SketchSpark is an open-source diagram editor and whiteboard that runs in your browser. Draw a flowchart, turn Mermaid code into editable shapes, or map a system with your team. You can start drawing without an account or an AI key.

**[Open SketchSpark](https://sketch-spark-diagrams.vercel.app/)** · [Editor guide](docs/editor.md) · [Run locally](#run-locally) · [Self-host with Node.js](docs/node.md) · [Deploy to the cloud](cloud/README.md)

[![SketchSpark whiteboard with an approval flowchart, a mind map and a Kanban board](public/opengraph.png)](https://sketch-spark-diagrams.vercel.app/)

## Create your first diagram

Choose **Approval flow** on the dashboard to edit a working example. Double-click a label to rename a step, then drag an arrow endpoint to reconnect it. Press **?** for shortcuts or **Ctrl/Cmd + K** to find a command.

Already have a diagram in Markdown? Open **New board → Export → Import Mermaid**, paste the following code, and preview it before importing.

```text
flowchart LR
  A[Commit] --> B{Tests pass?}
  B -->|Yes| C[Deploy]
  B -->|No| D[Fix issues]
  D --> A
```

SketchSpark supports a [subset of Mermaid flowcharts](docs/editor.md#export-and-import). Use **JSON** to preserve the exact layout, styles and connections for later editing. Choose **SVG** for scalable graphics, **PNG** for slides or **PDF** for an A4 printout.

## What you can do

- **Start from a template.** Choose from 12 built-in designs, including mind maps, org charts, Kanban boards and web architecture diagrams. Save your own templates for reuse.
- **Edit on the canvas.** Connect shapes with automatically routed arrows, adjust bends, align objects and organize layers. Restore earlier versions from local history.
- **Collaborate in a room.** Create a shared copy of a board and invite editors or reviewers. Keep the owner link private.
- **Draft with AI.** When Gemini is configured, use **Ask AI** to generate a diagram, revise a selection or simplify labels. Review the preview before applying changes.

## Run locally

Install **Node.js 22.18 or newer** and npm. Use Node.js 24 for the cloud tools.

```sh
git clone https://github.com/kaushalsahu07/sketch-spark-diagrams.git
cd sketch-spark-diagrams
npm ci
npm run dev
```

Open the URL printed by Vite, usually [http://127.0.0.1:8080](http://127.0.0.1:8080). Drawing, templates, exports and local rooms work with no environment file.

To serve the production build locally, stop the development server and run these commands from the repository root.

```sh
npm run build
npm start
```

## Where your work is saved

| Workspace | Personal boards | Shared rooms |
| --- | --- | --- |
| Local development or Node.js hosting | IndexedDB in the current browser | Node.js API and SQLite |
| Hosted app as a guest | IndexedDB in the current browser | Sign in to create or join a room |
| Hosted app while signed in | Cloudflare D1 with local copies | Cloudflare Worker, Durable Objects and D1 |

**Keep a backup of local work.** Browser storage is specific to your browser profile, protocol, hostname and port. For example, `localhost` and `127.0.0.1` have separate boards. Export JSON before clearing site data or moving devices.

To copy guest drawings into your account, sign in and choose **My boards → Review offline boards**. Select the boards you want and wait for **Saved to cloud**. The original guest boards remain separate. Version history and personal templates stay in the browser.

## Configuration and deployment

For optional local settings, copy [`.env.example`](.env.example) to `.env` if you don’t already have one. Restart the server after changes.

| Setting | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Enables AI diagram generation on the server. See [what gets sent to Gemini](docs/editor.md#optional-ai-setup). |
| `ROOM_DATA_DIR` | Sets the persistent directory for Node.js room storage. The default database is `~/.sketchspark/rooms.sqlite`. |
| `SKETCH_PUBLIC_API_ORIGIN`, `SKETCH_PUBLIC_SUPABASE_URL`, `SKETCH_PUBLIC_SUPABASE_KEY` | Set all three together for cloud mode. Leave all three unset for local mode. Use a Supabase publishable key. |
| `SKETCH_PUBLIC_SITE_ORIGIN` | Sets the public HTTPS origin for canonical links and the sitemap. Omit the trailing slash. This setting works independently of cloud mode. |

**All `SKETCH_PUBLIC_*` values are visible in the browser.** Keep server secrets, private environment files, production Wrangler configuration, room links and database backups out of Git.

### Hosting options

- **[Node.js](docs/node.md)** serves the Vite build and local APIs together. Follow the hosting guide to configure an HTTPS reverse proxy, access controls, quotas and SQLite backups.
- **[Cloud](cloud/README.md)** uses Vercel for the frontend, Supabase Auth for accounts and Cloudflare for the API and storage. Apply the Supabase signup consent migration separately from the D1 migrations. Configure the public settings before running `npm run build:cloud`.

### Search and AI discovery

The production build generates page metadata, structured data, `sitemap.xml`, `robots.txt` and `llms.txt`. Public links default to `https://sketch-spark-diagrams.vercel.app`. Set `SKETCH_PUBLIC_SITE_ORIGIN` and rebuild when deploying to another domain.

The [diagram guide](guide.html), [privacy policy](src/pages/Privacy.tsx) and [terms](src/pages/Terms.tsx) are available as static HTML. Update [discovery metadata](server/discovery.ts) and the [social preview image](public/opengraph.png) when product details change.

## Development

The frontend uses React, TypeScript, Fabric.js and Vite. The local server and cloud backend share diagram validation and collaboration logic.

| Path | Contents |
| --- | --- |
| [`src/features/`](src/features/) | Dashboard, editor, AI assistant, import, export and live rooms |
| [`src/storage/`](src/storage/) and [`src/cloud/`](src/cloud/) | Browser storage, sign-in and synchronization |
| [`src/shared/`](src/shared/) | Diagram conversion, validation, collaboration and policy versions |
| [`server/`](server/) | Node.js server, AI requests, room storage and build metadata |
| [`cloud/`](cloud/) and [`supabase/migrations/`](supabase/migrations/) | Worker, Durable Objects, D1 migrations and signup consent migration |
| [`tests/`](tests/) | Automated tests and the editor history benchmark |

### Verify a change

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

For cloud changes, run `npm run test:cloud`. It bundles the Worker and runs a local smoke test with disposable D1 storage. It does not publish a deployment.

For editor performance changes, run `node --import tsx tests/history-benchmark.mjs` to measure edit processing with 100, 500 and 1,500 rectangles. The benchmark excludes network, storage and browser rendering.

### Contributing

Open a pull request with a summary of the change and the checks you ran. For layout changes, include desktop and mobile screenshots using sample boards. Review `git diff --cached` for private data before committing.

## License

[MIT](LICENSE) · Maintained by [Kaushal Sahu](https://github.com/kaushalsahu07).
