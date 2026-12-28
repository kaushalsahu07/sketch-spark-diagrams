# SketchSpark

SketchSpark is a browser-based diagram editor built with React, TypeScript and Fabric.js. Start with a blank canvas or one of 12 editable templates, connect shapes, and export your work as JSON, SVG, PNG, PDF or Mermaid. You can invite collaborators to a shared copy or use Gemini to draft a diagram.

[Editor guide](docs/editor.md) | [Node hosting](docs/node.md) | [Cloud deployment](cloud/README.md) | [License](LICENSE)

## Run locally

Use Node.js 22.18 or newer and npm. Node.js 24 is recommended for the cloud tools. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the address printed by Vite, normally [127.0.0.1:8080](http://127.0.0.1:8080). Choose **New board**, then **Flowchart** to insert a starter diagram. Press **?** for shortcuts or **Ctrl/Cmd + K** to find a command.

Local drawing, templates, exports and rooms work without an account or API key. Keep the same browser profile, protocol, hostname and port to see saved boards. Export editable JSON before clearing browser data or moving to a different device.

## Choose where to store your work

| Mode | Personal boards | Shared rooms |
| --- | --- | --- |
| Local development or [Node hosting](docs/node.md) | IndexedDB in the current browser | Node API and SQLite in `~/.sketchspark/rooms.sqlite` by default |
| [Cloud deployment](cloud/README.md) | Supabase sign-in and D1 sync with local copies | Cloudflare Worker, Durable Objects and D1 |

Version history and personal templates stay in the browser in both modes. Starting a room creates a separate copy. Share the reviewer or editor invitation and keep the owner link private. Loopback URLs only work on the same computer.

## Optional configuration

Copy [.env.example](.env.example) to `.env` only if you need local settings and the file does not already exist. Restart the server after changes.

- Set `GEMINI_API_KEY` on the server to enable diagram generation. The [editor guide](docs/editor.md#optional-ai-setup) explains what gets sent to Gemini.
- Set `ROOM_DATA_DIR` to a private persistent directory for Node room storage. See [Node hosting](docs/node.md) for proxy authentication, quotas and backups.
- Leave all three `SKETCH_PUBLIC_*` settings unset for local mode. For cloud mode configure all three together. These values are visible to browsers.

## Search and AI discovery

The production build generates canonical links, structured data, a static privacy page, `sitemap.xml`, `robots.txt` and `llms.txt`. It uses `https://sketch-spark-diagrams.vercel.app` by default. When changing domains, set `SKETCH_PUBLIC_SITE_ORIGIN` to the new HTTPS origin without a trailing slash and rebuild. Keep the examples in `guide.html` and the summary in `server/discovery.ts` in sync with editor features.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `src/features/` | Dashboard, editor, assistant, import/export and live rooms |
| `src/pages/`, `src/components/`, `src/contexts/` | Routes, reusable UI and theme |
| `src/storage/`, `src/cloud/` | IndexedDB, synchronization, sign-in and API client |
| `src/shared/` | Validation, diagram conversion and collaboration logic shared with the server |
| `server/` | Node entry point, access controls, AI and SQLite room APIs |
| `cloud/` | Worker, Durable Object, Wrangler template and D1 migrations |
| `public/`, `index.html` | Static assets and browser entry point |
| `tests/`, `docs/` | Automated checks, benchmark and guides |

## Verify a change

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:cloud
npm audit
```

The tests use local HTTP services and mocked provider responses. The cloud check bundles the Worker and runs a disposable local database without publishing. The audit contacts the npm registry.

Run `npm start` after building to serve the local production bundle with Node. For a cloud frontend, use `npm run build:cloud` with the [required public settings](cloud/README.md#3-vercel). For performance testing, run `node --import tsx tests/history-benchmark.mjs` to measure edit processing for 100, 500 and 1,500 rectangles, excluding network, storage and browser paint.

## What belongs on GitHub

- **Commit** source, assets, tests, docs, migrations, the license, `.gitignore`, `.env.example`, `package.json`, `package-lock.json`, build configuration, `vercel.json` and the placeholder `cloud/wrangler.jsonc`. Use npm to keep a single lockfile.
- **Keep private** real environment files, API keys, certificates, invitation URLs, database files and backups, `cloud/.dev.vars` and `cloud/wrangler.production.jsonc`.
- **Leave generated files out** including `node_modules/`, `dist/`, `.wrangler/`, `.vercel/`, coverage, browser reports and logs.

Before pushing, review `git status --short` and `git diff --cached`. Ignore rules only apply to untracked files. If a credential has already been published, revoke it and replace it.

## Contributing

Create a branch, run the checks above and open a pull request with a summary and test results. Include desktop and mobile screenshots for layout changes, using sample boards without private links.

Released under the [MIT License](LICENSE). Maintained by [Kaushal Sahu](https://github.com/kaushalsahu07).
