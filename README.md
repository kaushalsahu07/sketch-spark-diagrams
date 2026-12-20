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

The dashboard lets you search, sort, star, rename and duplicate boards. Restore deleted boards from Trash. Open a board's version history to preview and restore up to 15 previous autosaves. A restored drawing becomes the latest revision.

Boards and versions stay in IndexedDB in the current browser profile. Use the same protocol, hostname and port each time. The first visit imports a valid legacy drawing from local storage and leaves the original untouched. A board link only opens in a browser with that board. Export JSON before clearing site data or switching devices.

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

## Optional AI setup

Copy .env.example to .env if you have no .env file. Configure GEMINI_API_KEY for diagram generation and COHERE_API_KEY for chat. Restart the server after changing credentials. GEMINI_MODEL and COHERE_MODEL override the model names. The editor works without AI.

The browser sends the prompt, theme and counts of object types to /api/ai. The server calls the selected provider. Never put provider credentials in VITE_ or SKETCH_PUBLIC_ variables. Revoke and replace keys used in earlier public builds.

## Production

```sh
npm run build
npm start
```

The Node server serves dist and /api/ai on 127.0.0.1 using PORT or 8080. Static hosting alone supports drawing but needs a separate same-origin AI endpoint to enable AI. For a public deployment, use an HTTPS reverse proxy, set APP_ORIGIN to the exact public origin without a trailing slash, and restrict /api/ai to authenticated users at the proxy. Keep secrets on the server.

The API checks the request origin and limits requests per process to 10 per socket IP and 60 overall per minute. A reverse proxy shares one socket IP across users. Configure per-user quotas at the gateway and spending limits at each provider. The built-in limits do not authenticate users.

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
