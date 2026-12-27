# SketchSpark

Draw and edit diagrams with React and Fabric.js. Start a blank board, choose from 12 editable templates, or import a SketchSpark JSON file or Mermaid flowchart.

## Run locally

Use Node.js 22.18 or newer and npm with the included package-lock.json.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite, normally http://127.0.0.1:8080. If you previously used localhost, keep using that hostname and port to see your existing local board.

## Managing boards

On the [cloud deployment](cloud/README.md), personal boards sync to D1 under your signed-in account. Open each original browser once after upgrading and wait for **Saved to cloud**. The dashboard sync button refreshes boards from other devices. Version history stays local. The local-only workflow below applies when cloud settings are absent.

The dashboard lets you search, sort, star, rename and duplicate boards. In Trash, restore a board or choose Delete and confirm permanent removal of the board and its saved versions. Open a board's version history to preview and restore up to 15 previous autosaves. A restored drawing becomes the latest revision.

Boards and versions stay in IndexedDB in the current browser profile. Use the same protocol, hostname and port each time. The first visit imports a valid legacy drawing from local storage and leaves the original untouched. A board link only opens in a browser with that board. Export JSON before clearing site data or switching devices.

## Editing tools

- Press **Ctrl K** (Command K on Mac) or choose the search icon to find tools and commands. Use Up, Down and Enter to choose. Press **?** for shortcuts.
- **Ctrl Shift L** opens Layers. Search, select, rename, lock, hide or drag layers to reorder them. Use the step buttons or **[** and **]** for one layer, and add Shift to send it to the back or front. Layer changes sync with collaborators. Hiding a layer keeps its contents in the drawing and editable JSON.
- Press **M** to toggle the minimap. Click or drag to pan. Focus the map and use arrow keys to navigate or Enter to fit. **Shift F** fits the selection.
- Select at least two objects and open Properties to align against the selection or its backmost object, or move the selection as a unit within the visible canvas. With three or more objects, leave Gap blank for equal spacing or enter a distance in pixels. **Shift H** and **Shift V** distribute with automatic spacing.
- In **My templates**, save the whole board or the current selection. The selection includes attached labels and connections between selected shapes. Pick a template in the editor to insert a copy in free space, or choose **Templates → My templates** in the dashboard to create a separate board. Rename and delete templates in either view. Templates are local to this browser, including those saved from a shared room.

## Export and import

Choose the full board or select objects before opening Export & import. Selected shapes include their labels and the connectors between them. The editing grid stays out of exports.

- JSON preserves editable connections, styles, groups and locks. From the dashboard, import creates a new board. In the editor, JSON replaces the current drawing and can be undone.
- SVG is scalable. PNG and PDF use a raster image with a maximum long edge of 4,096 pixels. PDF fits the drawing on one A4 page, choosing portrait or landscape automatically.
- Mermaid exports flowchart code for supported nodes and connections. Paste code or load a .mmd file to preview it. Importing in the editor inserts editable objects beside the current drawing.

```mermaid
flowchart LR
  A([Request]) --> B{Approved?}
  B -->|Yes| C[Publish]
  B -->|No| D[Revise]
```

Mermaid import supports a subset of graph and flowchart syntax with TD, TB, BT, LR and RL directions, labeled links, chains, and basic shapes. Use up to 150 nodes, 250 links and 30,000 characters. Sequence diagrams, subgraphs, styling directives and self-loops are unsupported. Use JSON to preserve exact layout and styling.

## Shared rooms

Choose Share and Start room to upload a working copy of up to 1 MB. Shared boards remembers rooms created or joined under your account. Open the app once on each original browser to import older saved links. If a link was never saved there, reopen the invitation. Share only the reviewer or editor link. Anyone holding a link has its permissions, including saving a local copy. Display names are self-reported.

- Editors and owners enter a live canvas. Open the people button to copy invite links as owner, change your display name, comment or save a local copy. Reviewers see the live preview and can comment. The count includes all connected tabs. Rooms retain the last 100 comments.
- Open **Room and comments** to hide other cursors locally or follow an editor’s viewport. Click the canvas, use the wheel or choose Stop following to take control again. Arrows at the edge show off-screen pointers. Cursor positions, view centers, zoom and text-editing status are transient and visible to other editors. Pointers fade after five seconds. Reduced-motion settings disable interpolation.
- Free cursor movement sends samples about every 150 ms, or 120 ms during fast motion, with longer intervals above three editors. While a request is in flight, queued free moves use the latest coordinates. The remote pointer interpolates between updates and can estimate up to 20 screen pixels ahead, or up to 72 pixels after two consistent steps at least 200 ms apart. A final exact position settles the pointer when movement stops. Drawing and dragging retain their separate 6 updates per second target, reduced above four editors. Selections and gesture completion flush promptly. Hidden tabs clear their presence once and pause cursor traffic. A lone editor sends no cursor traffic, even with reviewers present.
- Edits sync automatically. Clients send a required revision with each change. Independent objects merge automatically. When the same object changes or disappears, the stale edit stops and you can keep a local copy. Reopen AI previews if the room changes. Refresh old editor tabs after upgrading the server.
- Wait for Live before closing. Transient failures retry while the room is open. After a reload, Shared boards offers Retry sync if the saved link still permits editing and the original revision matches. Recover local copy preserves the drawing separately when the room has changed. Drafts use IndexedDB and contain no room tokens.
- Owners can replace either shared link under Manage access or create up to 50 named, individually revocable links. Replacing a shared link disconnects its users. Named links remain independent. Links grant access to anyone who has them. Keep the owner URL private.
- In cloud mode, removing a shortcut hides it across your devices. The room remains available to anyone with a valid link. Open the link again to add it back. Use Refresh rooms to pick up changes from other devices. Sign out on shared computers.
- Boards allow 3,000 top-level objects. Local drawings and JSON imports/exports allow 5 MiB. Shared drawings allow 1,000,000 bytes.
- Each room supports 32 connected tabs. Allow streaming POST responses on /api/rooms without proxy buffering and keep connections open between 12-second heartbeats.
- Room links have no expiry. The owner can permanently delete a room, its comments and links. The original personal board stays separate. Keep the owner URL private. Shared boards uses the highest valid permission among saved links. Without cloud configuration, shortcuts are browser-only and clearing site data removes them.
- SQLite saves room data, permissions and the latest 100 comments in ~/.sketchspark/rooms.sqlite by default. Set ROOM_DATA_DIR to a private persistent directory outside the web root for deployments. Keep the same origin and directory across restarts, restrict filesystem access and use SQLite-aware backups. The database contains invitation credentials. Rooms created by the old memory-only server cannot be recovered after shutdown.
- Use one Node process for each deployment so live events reach every connected participant. Editors see named selections and temporary previews during drawing, dragging, resizing and rotation. Only completed edits are stored. Previews are limited to 200 objects and approximately 75 KB, with larger edits synchronized on completion.
- Loopback links only work on the same computer. For other devices use a shared HTTPS deployment with APP_ORIGIN configured. Restrict /api/rooms to trusted participants at the reverse proxy and apply per-user quotas. Static hosting without an API cannot create rooms.

## Optional AI setup

In Ask AI, choose Simplify labels to review shorter wording for the selection, board or flowchart preview. Familiar phrases such as Application Programming Interface (API) and User Interface (UI) are handled locally. Unfamiliar labels are deduplicated and sent together to Gemini, up to 100 per request. Suggestions are reused in memory until reload. Uncheck any unwanted replacements before applying. Local suggestions work without a key.

Copy .env.example to .env if you have no .env file. Configure GEMINI_API_KEY and restart the server. GEMINI_MODEL optionally overrides the model name. The editor works without AI.

Open Ask AI, choose Diagram or Flowchart and describe what to draw. Simple allows up to 7 nodes and Medium allows up to 14. Review the preview and choose Add to canvas. Center looks for open space near the visible center. Right, Below and manual placement also avoid existing objects.

To edit one diagram, select a shape or arrow in it before opening Ask AI. The preview includes connected shapes, arrows and labels. Check the scope before submitting. Use Replace selection to rebuild that diagram or Add as copy to keep the original. Layout and styles are regenerated. Locked items, groups and freehand paths cannot be replaced. Auto-layout runs locally.

Server instructions live in `server/ai/prompt.ts`. Gemini configuration and requests live in `server/ai/ai.service.ts`. Use the included npm scripts to load the server TypeScript modules.

The browser sends prompts and theme to /api/ai. Generating from scratch sends no board content. Revising a flowchart sends the displayed code to Gemini. Never put provider credentials in VITE_ or SKETCH_PUBLIC_ variables. Revoke and replace keys used in earlier public builds.

The server separates instructions from reference data, filters common prompt overrides and validates diagram output. Models have no tools or direct board access. Filters can miss attacks or reject legitimate wording. Review shared diagram labels before sending them and inspect previews before applying changes.

## Cloud deployment

See the [cloud deployment guide](cloud/README.md) for Vercel, Supabase Auth, Cloudflare Workers, Durable Objects and D1. Run `npm run test:cloud` for a local simulation using temporary data and test signing keys. Cloud users sign in before opening a room link. Board roles still come from the link.

## Local Node build

```sh
npm run build
npm start
```

The Node server serves dist and /api/ai on 127.0.0.1 using PORT or 8080. Static hosting alone supports drawing but needs a separate same-origin AI endpoint to enable AI. For a public deployment, use an HTTPS reverse proxy, set APP_ORIGIN to the exact public origin without a trailing slash, and restrict /api/ai to authenticated users at the proxy. Keep secrets on the server.

### API protection and limits

Both APIs check origin. For public deployments set GATEWAY_SECRET to a long random value shared only with your authenticating reverse proxy. Keep Node on loopback. After authentication the gateway must **overwrite** X-Sketch-Gateway with that secret and X-Sketch-User with a stable account identifier. Never forward client values for either header. Configuring the secret makes missing or invalid credentials fail closed. Without it, development uses the socket IP and users behind one proxy share a budget. The app does not provide user sign-in.

SQLite tracks daily reservations across restarts. Defaults allow 20 room creation attempts per user, 200 overall, and 1,000 stored rooms. AI allows 10 requests per user and 60 overall per minute, plus 100 provider attempts per user and 500 overall per UTC day. Configure limits in .env.example. Requests can have different costs, so configure billing controls with the provider too. Cursor traffic has a separate budget from board saves.

The npm override scopes jsdom 27.4.0 to Fabric's optional Node adapter to resolve the parse5 advisory. Revisit it when Fabric updates that dependency.

## Working on the canvas

- Start with the flowchart or pick a tool. Click to place a shape at its default size, or drag to size it. Shift constrains proportions. Double-click text to edit.
- With Arrow (A) or Line (L), drag between shape edges. The highlighted dot shows where the connector will attach. Drop near the center for automatic side selection. Select an existing connector and drag either round endpoint to reconnect it.
- Connectors automatically route around intervening boxes. Select a connector and click or drag the + on any segment to insert a bend. Drag each diamond independently, double-click it to remove one bend, or choose Reset path in Properties to clear all bends. Each connector supports up to 64 bends. Leave space between shapes so there is a clear route.
- Text (T) fits the words as you type. Press Enter to add a new line. Existing wrapped paragraphs and custom-width text boxes keep their width.
- Hold Space and drag to pan, or use the hand (H). Zoom with the wheel or pinch. F fits the drawing. Click the zoom percentage for 100%. Open the minimap and tap a location to navigate.
- Toggle the dotted grid (G), snapping and alignment guides separately. Hold Alt while moving to bypass snapping. Shift-click to select several objects and use the alignment controls in Properties.
- Use Ctrl/Cmd+C, X, V or D to copy, cut, paste or duplicate within the editor. Ctrl/Cmd+G groups or ungroups a selection. Groups support one level. Group standalone shapes before connecting or labeling them.
- On smaller screens, select an object and tap the sliders on the bottom toolbar to open Properties. The question mark opens the shortcut guide.

## Editing and recovery

- Use Ctrl/Cmd+Z to undo and Ctrl/Cmd+Shift+Z or Ctrl+Y to redo. History retains up to 50 changes in memory and resets on reload.
- The editor accepts SketchSpark shape and text JSON up to 5 MB and 3,000 objects. External images, nested groups and arbitrary Fabric properties are unsupported. Import replaces the board and can be undone.
- If another tab saves a conflicting version, export JSON to preserve your edits before reopening. When possible, the same tab recovers interrupted saves as separate boards on reload.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm audit
```

Tests use local HTTP requests and mocked provider responses. They require no AI credits.

## Contributing

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/AmazingFeature`)
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

## Acknowledgments

- Thanks to all contributors who have helped shape this project
- Special thanks to the open-source community for the amazing tools and libraries

## Contact

For any inquiries, reach out at [kaushalsahu.me@gmailcom](mailto:kaushalsahu.me@gmailcom).<br>
GitHub: [@kaushalsahu07](https://github.com/kaushalsahu07).<br>
Linkedin: [@kaushalsahu07](www.linkedin.com/in/kaushalsahu07).<br>
Instagram: [@cd.kaushal](https://www.instagram.com/cd.kaushal?igsh=cTVram1ia3Vvamxz).<br>
Portfolio: [Website Link ](https://kaushalsahu07.github.io/portfolio/).<br>
X (Tweeter): [@kaushalsahu_07](https://x.com/kaushalsahu_07?t=7nk-jApWrJkgW6YwklJZWQ&s=09).<br>

### Large boards and performance checks

Run `node --import tsx tests/history-benchmark.mjs` on an idle machine to compare median commit and remote edit processing for 100, 500 and 1,500 rectangles. It exercises Fabric objects and 20 local edits. It excludes network, storage latency and browser paint. History bytes measure serialized undo and redo payloads, excluding JavaScript object overhead.

The local dashboard upgrades IndexedDB to version 2 on first use. It indexes board summaries in the same transaction as drawing changes. Close older tabs if the upgrade waits for them. Visible cards generate revision-specific thumbnails during idle time. Both local and shared views display 24 boards per page.

Allow low-priority POST requests to `/api/rooms/cursor` through the same authenticated gateway as `/api/rooms`. Cursor updates have independent limits and use the existing live stream for delivery. Slow receivers get the latest pending position for each collaborator.
