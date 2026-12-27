# Configuration

What the tablet keeps, how to point it at a server, and setups for a race day. Keys and shortcuts are in
the [README](../README.md#using-it).

---

## What the tablet keeps

The tablet keeps its own settings in the browser's **localStorage**. Checks and flags are not among them:
they live on the server and reach every tablet.

| What | Storage key |
|------|-------------|
| Settings (server address, history, theme, sort order) | `c123-penalty-check-settings` |
| Gate groups | `c123-penalty-check-gate-groups-{eventId}-{courseId}` (`-{eventId}-race-{raceId}` while the course is not known) |
| Selected race | `c123-penalty-check-selected-race` |
| Unresolved corrections of this tablet | `c123-penalty-check.unresolved-writes` |
| Server found by the network search | `c123-server-url` |

---

## Server address

The address is set in Settings (Ctrl+,), Server tab, as `host:port` (for example `192.168.1.100:27123`) or a
full `ws://host:port/ws` URL. **Save & Reconnect** applies it; the header shows LIVE when the tablet is
connected.

Where the address comes from, in order:

1. **An address saved in Settings** is used as it is. Nothing else is tried.
2. **`?server=<host>:<port>`** in the page address, for example `http://<web-server>/?server=192.168.1.100:27123`.
3. **The last server found** on this tablet.
4. **A search of the network**, up to 10 s, from the subnet of the web server that serves the app and then
   common home subnets. What it finds is saved.

Steps 2 to 4 run only while no address has been saved: the default `ws://localhost:27123/ws` counts as not
saved. Once an address is saved, `?server=` is ignored. **Scan Network** in Settings runs the search on
demand and fills the field; it does not save it.

**Test Connection** asks the typed address (`/api/discover`, 3 s) and shows Connected or Error for that
address, not for the current connection.

`localhost` means the tablet itself. Use it only in a browser on the laptop that runs c123-server.

Behind a reverse proxy with TLS use `wss://timing.example.com/ws`; the REST calls then follow over HTTPS.

---

## Display

Settings, Display tab: the sort order of the grid (start order, bib, results) and the theme (auto, light,
dark). Nothing else is configurable there.

---

## Gate groups

Gate groups split the course into sections, so each person checks a part of it. They are kept per event
and course: both runs on one course share them, and a new course starts without groups of its own. A course
with sectors gets its sector groups automatically, once.

Settings, Display tab, **Edit Gate Groups**: **+ Add Group** (name, color, gates), **+ From Course Sectors**
(adds the sector groups that are missing; your own groups stay). Edit and remove are on each group's row.

Tap a group in the bar above the gate numbers to show only its gates; tap it again to show all.

Shift+Space, the section handle and the menu entry "Verify section" check the selected group when it holds
the gate. Otherwise they use the first group that holds it, so delete overlapping sector groups you do not
want before relying on a section. In the bar above the gates a gate belongs to the first group that holds it, so an
overlapping group may get no button of its own.

Example, a 20-gate course with three people: "Start section" 1-7, "Middle section" 8-14, "Finish section"
15-20. A group need not be a run of gates; "Reverse gates" 3, 7, 12, 15 is fine.

---

## Setups

### One tablet

```
Canoe123 -> c123-server -> c123-penalty-check (browser)
```

- Server address: `<server-ip>:27123` (`localhost` only in a browser on the laptop itself).
- Gate groups: not needed; the tablet shows all gates.

### Several people checking sections

```
Canoe123 -> c123-server -> c123-penalty-check (person 1)
                         -> c123-penalty-check (person 2)
                         -> c123-penalty-check (person 3)
```

- Server address: the same on every tablet.
- Gate groups: a different section on each tablet; select it in the bar above the gates.
- Checks are shared through the server: every tablet sees every check.

### Chief judge and controllers

The chief judge selects no group and sees all gates; each controller selects the assigned section.

### Testing and demo

Without a server: `npm run dev`, then open `http://localhost:5173/?source=fixture&fixture=slalom-k1m-populated-grid`.
Commands send nothing there.

Against a replayed recording: start c123-server's dev environment (`node scripts/dev-env.mjs --recording <id>`
in `../c123-server`; it needs the private recordings), run `npm run dev` here and enter the printed
`<host>:<port>` in Settings, Server.

---

## Troubleshooting

### The header does not show LIVE

1. Check c123-server is running and the laptop is reachable from the tablet.
2. Check the address in Settings, Server tab (`host:port`, or `ws://`, not `http://`).
3. Check the firewall allows port 27123.
4. Press **Test Connection**; it asks the typed address. After **Save & Reconnect**, watch for LIVE in the header.

### A correction does not go through

A row that takes no correction (run still open, team boat) sends nothing; long-press a cell to read why.
A correction the server refused, or that got no answer, is listed under the indicator in the footer
(Corrections) with its reason. After "no answer", check the value in the grid before sending again.

### Settings not saving

1. Check the browser's localStorage is enabled; private browsing may not keep it.
2. If the stored settings are corrupt, remove only that entry: `localStorage.removeItem('c123-penalty-check-settings')`.
   Do not use `localStorage.clear()`: it also drops this tablet's list of unresolved corrections and all
   gate groups.

### Gate groups are missing

Groups belong to the event and course. After a new event, or on another course, groups start empty; a
course with sectors gets its sector groups automatically, or press **+ From Course Sectors**.

---

## Looking at the stored data

In the browser's DevTools console:

```javascript
// settings
JSON.parse(localStorage.getItem('c123-penalty-check-settings'))

// all gate-group entries of this tablet
Object.keys(localStorage).filter((k) => k.startsWith('c123-penalty-check-gate-groups'))

// copy all of this tablet's data to another browser: run the first line here, paste its result into the second there
copy(JSON.stringify(localStorage))
Object.entries(JSON.parse(PASTED_TEXT)).forEach(([k, v]) => localStorage.setItem(k, v))
```

The import overwrites keys of the same name. Replace `PASTED_TEXT` with the pasted text in quotes.

---

## See also

- [README.md](../README.md) - install, using the app, shortcuts
- [API.md](./API.md) - what the tablet calls
- [c123-server documentation](https://github.com/OpenCanoeTiming/c123-server)
