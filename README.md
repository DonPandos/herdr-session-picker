# herdr-session-picker

A mod for the Herdr desktop app. It lists your herdr-core sessions and lets you open, switch to or create one, each in its own Herdr window.

![The session picker over a Herdr window](preview.png)

## What problem it solves

One Herdr window talks to one herdr-core session. The window gets the session from `HC_SESSION` when it starts, and you cannot change it later. To work in another session, you must start another window with other settings.

This mod gives you a session switch like the one in tmux or the `herdr` terminal app. Press one key, choose a session, and Herdr shows that session's window. If the session has no window yet, the mod starts one for you.

## Features

- Lists every herdr-core session on this computer.
- Shows which session this window uses, which sessions have a running core, and which sessions already have a window.
- Opens a session in a new Herdr window, with its own app home.
- Switches to a session that already has a window. On macOS it shows that window and hides the current one. On Linux it brings that window to the front (see [Linux](#linux)).
- Creates a new session from a name you type. It checks the name first.
- Filters the list while you type.
- Opens with `cmd-shift-o` or from the command palette ("Sessions").

## Requirements

- **macOS or Linux.** Windows is not supported.
  - macOS: the mod uses `open`, `lsof`, `osascript` and the `.app` bundle layout.
  - Linux: the mod reads `/proc` and needs `awk`, `readlink` and `setsid` (or `nohup`). To bring an open window to the front it needs `wmctrl`, which works only on X11. The Linux support was tested only in a container, not with a real Herdr Linux window.
- **Herdr desktop app.** Tested with herdr-app 0.1.18 and 0.1.20 on macOS.
- **herdr-core** (`hc`). Tested with hc 0.1.23. The Herdr app installs it.

## Install

### A. Ask the Herdr agent

In the Herdr app, ask its agent:

> Add the mod herdr.dev/mods/DonPandos/herdr-session-picker

The agent reads the files and tells you what the mod does. Then it copies `mods/session-picker` into your app home, merges the key from `keys.json` and runs `herdr-app check`.

### B. Install by hand

1. Clone the repo:

   ```sh
   git clone https://github.com/DonPandos/herdr-session-picker ~/herdr-session-picker
   ```

2. Link the mod into the `mods` folder of your app home. The default app home is `~/.config/herdr-app`:

   ```sh
   ln -s ~/herdr-session-picker/mods/session-picker ~/.config/herdr-app/mods/session-picker
   ```

3. Add the key. Open `~/.config/herdr-app/keys.json` and add this line to the `"global"` section:

   ```json
   "cmd-shift-o": "mod.open:session-picker",
   ```

   If `cmd-shift-o` already does something for you, choose another key. Note: Herdr keeps an edited `keys.json` as yours. After an edit, Herdr does not add its new default keys to it any more.

4. Check the mod:

   ```sh
   HERDR_APP_HOME=~/.config/herdr-app herdr-app check ~/.config/herdr-app/mods/session-picker
   ```

   `herdr-app` is the app's program. On macOS it is `/Applications/Herdr.app/Contents/MacOS/Herdr` or `~/Applications/Herdr.app/Contents/MacOS/Herdr`. On Linux, use the path where you installed the app.

You only need to install the mod in the default app home. The mod adds itself to the app homes that it creates (see [Sessions and app homes](#sessions-and-app-homes)).

## User guide

### Open the picker

- Press `cmd-shift-o`.
- Or open the command palette (`cmd-shift-p`) and type "Sessions".
- Or from a terminal: `herdr-app do mod.open --name session-picker`.

### Keys

| Key | What it does |
| --- | --- |
| Type text | Filters the list. The filter ignores upper and lower case. |
| Up / Down | Moves the selection. At the end of the list it goes round to the start. |
| Enter | Opens the selected row. |
| Esc | Closes the picker. |

You can also click a row, or click **Esc** in the top right corner.

When the picker opens, it selects the first session that is not this window's session.

### What the rows show

Each row is one session:

- **●** (green dot): the core of this session runs. The row also says **core running**.
- **○** (empty dot): the core is stopped. The row says **core stopped**.
- **this window**: this window uses this session. You cannot open it again.
- **window open**: a Herdr window for this session is open (it can be hidden).

The line under the input shows this window's session, for example: "This window: web. Enter opens a session in a new window."

The same sessions, seen from the window of the session `api`:

![The picker in the window of the session api](docs/screenshots/picker-from-api.png)

### Open or switch to a session

Choose a session and press Enter.

- **The session has a window:** the mod shows that window and hides the current window.
- **The session has no window:** the mod starts a new Herdr window for it. When the new window is ready, the mod hides the current window. The mod waits up to 15 seconds. If the new window does not start in that time, the current window stays visible and shows an error.

If the core of the session is stopped, the new window starts it.

### Create a new session

Type a name that is not in the list. The last row becomes **New session "name"**. Press Enter on it to start a new window for that session. herdr-core creates the session when the window connects.

Name rules (the same rules as herdr-core):

- The name must not be empty. Spaces at the start and end are removed.
- The name must not be `.` or `..`.
- No control characters, and none of `/ \ : * ? " < > |`.
- The name must be short enough for the core's socket path. The limit is 103 bytes on macOS and 107 bytes on Linux for the full path, so the maximum name length depends on the length of your home folder path. With the default state folder and a short home folder path (about 12 characters), the limit is about 20 characters.

If the name breaks a rule, the row shows the problem in red and Enter does nothing.

### Hidden windows

On macOS, a switch hides the current window, like `cmd-h`. The window keeps running. It is only hidden. To get it back:

- Open the picker in any Herdr window and choose that session.
- Or use `cmd-tab`. Each Herdr window is its own app process, so `cmd-tab` can show more than one Herdr icon.
- Or click a Herdr icon in the Dock.

### Linux

- A new window starts as its own process (`setsid`), so it keeps running when the window that started it closes.
- The current window is not hidden. Both windows stay open.
- To bring a window that is already open to the front, the mod uses `wmctrl`. `wmctrl` works only on X11. On Wayland, or without `wmctrl`, the picker says that the window is open, and you switch to it yourself.
- A new window usually gets the focus by itself. If `wmctrl` cannot bring it to the front, this is not an error.
- If Herdr runs as an AppImage, the mod starts the AppImage file (`$APPIMAGE`) again for a new window.

### Separate GitHub logins per session

If the folder `~/.config/gh-<session>` exists, the mod starts the new window with `GH_CONFIG_DIR=~/.config/gh-<session>`. Then `gh` in that window, and the `gh` calls of its mods, use the login in that folder. Without the folder, the window uses your normal `gh` login.

### Sessions and app homes

- A **session** is a herdr-core session. Your terminals and agents live in it. Its folder is `${XDG_STATE_HOME:-~/.local/state}/herdr-core/<session>`.
- An **app home** is the folder of one Herdr window (`HERDR_APP_HOME`). It holds the window's layout, settings, keys and mods.

The mod uses one app home per session:

| Session | App home |
| --- | --- |
| `default` | the default home, `~/.config/herdr-app` (or `$XDG_CONFIG_HOME/herdr-app`) |
| any other name, for example `api` | `~/.herdr-app-api` |

When the mod creates an app home, it adds these symlinks, but only if the file does not exist yet:

- `<home>/mods/session-picker` → the mod folder, so the new window has the picker too.
- `<home>/keys.json` and `<home>/settings.json` → the files in the default home (not for the default home itself).

Herdr writes through these symlinks. So a change of keys or settings in one window (for example the zoom) changes them for all linked windows.

A new app home shows Herdr's welcome screen on its first start.

## How it works

1. **Read the sessions.** The mod runs a short `sh` script. The script lists the folders in `${XDG_STATE_HOME:-~/.local/state}/herdr-core/`. A session whose `core.lock` is open has a running core. On macOS the script checks this with `lsof`. On Linux it reads the open files in `/proc/*/fd`.
2. **Find this window's session.** It reads `HC_SESSION` from the window's environment. If it is empty, the session is `default` (herdr-core does the same).
3. **Find open windows.** For each other session it runs `herdr-app status` with `HERDR_APP_HOME=<home of that session>`. If the command succeeds, a window is open.
4. **Open a new window.** It creates the app home and the symlinks (see above). Then it runs:

   ```sh
   open -n -a Herdr.app --env HERDR_APP_HOME=<home> --env HC_SESSION=<session>
   ```

   On Linux it starts the Herdr program (`/proc/<pid>/exe`, or `$APPIMAGE`) with `setsid env HERDR_APP_HOME=<home> HC_SESSION=<session> <program>`. It removes `GH_CONFIG_DIR` from the inherited environment unless the session has its own `gh` folder.

5. **Switch.** It finds the process ID of each window from its socket `<home>/herdr-app.sock`. On macOS it uses `lsof -t`, then a small JavaScript for Automation script with `osascript`. The script uses AppKit to show and activate the target window and to hide the current window. On Linux it finds the socket's inode in `/proc/net/unix` and the process that holds it. Then it runs `wmctrl -ia <window>` for the first window of that process.

The mod does not use Herdr's own "raise" message, because macOS 14 and later ignores a request for focus from a background app. Mods also cannot run `app.hide`.

## Security

The mod runs programs on your computer. Read `mods/session-picker/main.js` before you install it. It is about 340 lines.

- **Programs it runs:**
  - Both systems: `/bin/sh`, `/usr/bin/env` and the Herdr app's own program (`herdr-app status`, and on Linux a new window).
  - macOS: `ps`, `/usr/sbin/lsof`, `/usr/bin/open`, `/usr/bin/osascript`.
  - Linux: `awk`, `readlink`, `setsid` (or `nohup`), `sort`, and `wmctrl` if it is installed.
- **Files it reads:** the herdr-core state folder (only the folder names and the `core.lock` files) and the app homes. On Linux also `/proc/net/unix` and the links in `/proc/*/fd` (only their targets, not the file contents).
- **Files it writes:** it creates app homes (`~/.herdr-app-<session>`) and the symlinks listed above. It never replaces or deletes a file.
- **Windows:** on macOS it shows, activates and hides Herdr windows through AppKit. On Linux it can only activate a Herdr window with `wmctrl`.
- **Network:** none.
- **No stop or delete actions.** It never stops a core and never deletes a session or a window.

## Limits

- macOS and Linux only. The Linux support was tested only in a container, not with a real Herdr Linux window. The `wmctrl` part was not tested.
- The session list shows only sessions that have a folder in the state folder. A session that never started is not in the list.
- The mod finds a window only if the window uses the home naming above. A window started with another `HERDR_APP_HOME` is not found, and the mod can start a second window for the same session.
- The name check does not know about `XDG_RUNTIME_DIR`, `HC_SOCKET` or a `socket` setting in the core config. With these, the real socket path limit can be different.
- Each session is still its own process and window, with its own size and position. The switch shows one window and hides the other. It is not a switch inside one window.
- No stop or delete actions. To stop a core, run `HC_SESSION=<name> hc server stop` yourself.
- Herdr watches the app home, not the folder behind a symlink. If you edit the mod and a window keeps the old version, close the picker and open it again. If that does not help, restart the window.
- Herdr writes `jsconfig.json` and `gpui-kit.d.ts` into the mod folder. They help your editor and are not part of the mod. `.gitignore` excludes them.

## Troubleshooting

**`cmd-shift-o` does nothing.**
- Check that the window's `keys.json` has the binding. A home that already had its own `keys.json` does not get the symlink to the default home's file.
- The window can be older than the mod or the key. Close the window and open it again.
- Use the command palette ("Sessions") instead.

**"Cannot find the window process for …"**
- The window does not answer on `<home>/herdr-app.sock`. Maybe it was started with another app home. Use the home naming in [Sessions and app homes](#sessions-and-app-homes).
- A new window took more than 15 seconds to start. Open the picker again and choose the session. It now has a window, so the mod switches to it.

**"Cannot switch to …"**
- macOS: `osascript` could not show the window. Try again, or use `cmd-tab`.

**"The … window is open, but this system cannot bring it to the front."** (Linux)
- `wmctrl` is not installed, or you use Wayland. Switch to the window yourself, for example with `alt-tab`.

**A session is not in the list.**
- The session never started on this computer, or the window uses another `XDG_STATE_HOME`.

**"Too long for the core's socket path."**
- Use a shorter session name.

**"Cannot find Herdr.app from …"** (macOS)
- The Herdr program does not run from inside `Herdr.app`. The mod needs the `.app` bundle to start new windows.

**"Cannot find the Herdr program from …"** or **"Cannot start …"** (Linux)
- The mod could not read the program path from `/proc/<pid>/exe`, or could not start it. Check that the Herdr program still exists at that path.

## Uninstall

1. Delete the symlink (or folder) `mods/session-picker` in each app home:

   ```sh
   rm ~/.config/herdr-app/mods/session-picker
   rm ~/.herdr-app-*/mods/session-picker
   ```

2. Remove the line `"cmd-shift-o": "mod.open:session-picker"` from your `keys.json`.
3. Optional: delete the app homes `~/.herdr-app-<session>` that you do not need. Close their windows first. Your terminals live in herdr-core, not in the app home. But the app home holds the window's layout and settings.

## License

MIT. See [LICENSE](LICENSE).
