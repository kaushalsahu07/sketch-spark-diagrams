# Self-host SketchSpark with Node.js

Install dependencies with `npm ci` at the [repository root](../README.md). Leave the three `SKETCH_PUBLIC_*` cloud settings unset for this deployment.

## Local Node build

```sh
npm run build
npm start
```

The Node server serves dist and /api/ai on 127.0.0.1 using PORT or 8080. Static hosting alone supports drawing but needs a separate same-origin AI endpoint to enable AI. For a public deployment, use an HTTPS reverse proxy, set APP_ORIGIN to the exact public origin without a trailing slash, and restrict /api/ai to authenticated users at the proxy. Keep secrets on the server.

## API protection and limits

Both APIs check origin. For public deployments set GATEWAY_SECRET to a long random value shared only with your authenticating reverse proxy. Keep Node on loopback. After authentication the gateway must **overwrite** X-Sketch-Gateway with that secret and X-Sketch-User with a stable account identifier. Never forward client values for either header. Configuring the secret makes missing or invalid credentials fail closed. Without it, development uses the socket IP and users behind one proxy share a budget. This Node deployment relies on the proxy for sign-in.

SQLite tracks daily reservations across restarts. Defaults allow 20 room creation attempts per user, 200 overall, and 1,000 stored rooms. AI allows 10 requests per user and 60 overall per minute, plus 100 provider attempts per user and 500 overall per UTC day. Configure limits in .env.example. Requests can have different costs, so configure billing controls with the provider too. Cursor traffic has a separate budget from board saves.

The npm override scopes jsdom 27.4.0 to Fabric's optional Node adapter to resolve the parse5 advisory. Revisit it when Fabric updates that dependency.

## Room storage and networking

- Each room supports 32 connected tabs. Allow streaming POST responses on /api/rooms without proxy buffering and keep connections open between 12-second heartbeats.
- SQLite saves room data, permissions and the latest 100 comments in ~/.sketchspark/rooms.sqlite by default. Set ROOM_DATA_DIR to a private persistent directory outside the web root for deployments. Keep the same origin and directory across restarts, restrict filesystem access and use SQLite-aware backups. The database contains invitation credentials. Rooms created by the old memory-only server cannot be recovered after shutdown.
- Use one Node process for each deployment so live events reach every connected participant. Editors see named selections and temporary previews during drawing, dragging, resizing and rotation. Only completed edits are stored. Previews are limited to 200 objects and approximately 75 KB, with larger edits synchronized on completion.
- Loopback links only work on the same computer. For other devices use a shared HTTPS deployment with APP_ORIGIN configured. Restrict /api/rooms to trusted participants at the reverse proxy and apply per-user quotas. Static hosting without an API cannot create rooms.

Allow low-priority POST requests to `/api/rooms/cursor` through the same authenticated gateway as `/api/rooms`. Cursor updates have independent limits and use the existing live stream for delivery. Slow receivers get the latest pending position for each collaborator.
