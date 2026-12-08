# Session picker

A dialog that lists the herdr-core sessions on this computer (macOS or Linux). The person sees which session this window uses, which cores run and which sessions already have a window. Enter opens the chosen session in its own Herdr window, or shows its window if it is already open, and (on macOS) hides the current window. Typing a new name creates a new session. It gives Herdr a session switch like tmux, although one Herdr window can only talk to one core session (`HC_SESSION`, fixed at start).

![Session picker](preview.png)

## What you see

A dialog overlay, 520px wide, centered over the window. Background `popover`, text `foreground`, 13px. Padding 18px, 10px gap between the parts. Top to bottom:

1. **Header row.** "Sessions", 15px semibold, on the left. On the right a small "Esc" button: 11px, color `dim`, padding 6px × 2px, radius 5px; on hover background `hover` and text `foreground`.
2. **Input.** A row 36px high, padding 10px, radius 9px, 1px border in `accent`, background `background`. The input fills it, text 12.8px. Placeholder: "Filter, or type a new session name…".
3. **Hint line.** 11.5px, color `dim`. It shows, in this order of priority:
   - "Opening <name>…" while an open runs;
   - the last message (error or note), in color `blocked`;
   - "This window: <session>. Enter opens a session in a new window." when the sessions are loaded;
   - "Reading sessions…" before that (empty in `herdr-app check`).
4. **List.** Max height 340px, scrolls with a scrollbar, 2px gap, 4px bottom padding. Each row: 34px high, 4px side margin, 10px side padding, radius 7px, 10px gap, items centered. The selected row has background `hover`.
   - **Session row:** a 12px wide mark: "●" in `ansi2` if the core runs, "○" in `dim` if not. Then the name (fills the row, truncated). Then small labels, 11px:
     - "this window" in `accent` (only on the current session; the name is then `muted` and semibold);
     - "window open" in `muted` (another session that has a window);
     - "core running" or "core stopped" in `dim` (every row).
   - **New row** (last row, see below): "+" in `muted`, then `New session “<name>”` in `foreground` (or `dim` if the name is bad), then the error, 11px, in `blocked`.

Rows sort by name (`localeCompare`).

## How it behaves

- **Open:** key `cmd-shift-o` (`mod.open:session-picker` in the `global` section of `keys.json`), or the palette entry "Sessions: open or create a core session", or `herdr-app do mod.open --name session-picker`.
- **Focus:** the input gets focus at once, and a second time after 600ms (`cx.timer.after`).
- **Load:** the sessions are read in the background after the dialog opens. The first selection is the first row that is not the current session (only if the person has not typed yet). Then the mod checks, in parallel, which other sessions have a window, and draws again.
- **Filter:** typing filters by a case-insensitive substring of the name and resets the selection to the first row.
- **New row:** shown at the end when the trimmed filter is not empty and is not an exact session name. It carries the result of the name check.
- **Keys:** Up/Down move the selection and wrap round. Enter (the input's submit) chooses the selected row. Esc closes the dialog. Up, Down and Esc stop propagation. Clicks on a row choose it; the Esc button closes.
- **Choose:**
  - Nothing happens while an open runs.
  - New row with a bad name: the error becomes the message.
  - The current session: message "This window already shows <name>."
  - Otherwise the hint shows "Opening <name>…", the open runs, and on success the dialog closes. On failure the error becomes the message and the person can try again.
- **Open a session:**
  1. App home: `~/.herdr-app-<name>`; for `default` the default home `${XDG_CONFIG_HOME:-~/.config}/herdr-app`.
  2. If that home's window answers, switch to it (see Switch) and stop.
  3. Prepare the home: create `<home>/mods`; add the symlink `<home>/mods/session-picker` to this mod's real folder; for a home that is not the default home, add symlinks `keys.json` and `settings.json` to the default home's files. Each link only when nothing (not even a broken link) is there. Never replace a file.
  4. Environment: `HERDR_APP_HOME=<home>`, `HC_SESSION=<name>`, and `GH_CONFIG_DIR=~/.config/gh-<name>` if that folder exists. macOS: `open -n -a <Herdr.app> --env …` for each. Linux: start the Herdr program detached (`setsid env [-u GH_CONFIG_DIR] <vars> <program>`, output to `/dev/null`, `nohup` if there is no `setsid`); remove the inherited `GH_CONFIG_DIR` when the session has no gh folder.
  5. Switch to the new window, waiting up to 15s (30 tries, 0.5s apart) for its socket. If it never answers, the current window stays visible and the error shows. On Linux a failed switch after a start is ignored (a new window usually takes focus by itself).
- **Switch:** find the target window's PID and this window's PID. macOS: show and activate the target (all its windows); then hide this window (unless it is the same PID). The result is one visible Herdr window. Linux: activate the first window of the target PID with `wmctrl`; this window stays.
- **Errors** (shown as the message): "Cannot read sessions: …", "Cannot find Herdr.app from …" (macOS), "Cannot find the Herdr program from …" (Linux), "Cannot prepare <home>: …", "open failed: …" (macOS), "Cannot start <program>: …" (Linux), "Cannot find the window process for <home>.", "Cannot switch to <home>: …" (macOS), "The <home> window is open, but this system cannot bring it to the front[ (install wmctrl; X11 only)]. Switch to it yourself." (Linux).
- No stop, delete or rename actions.

## Built from

- **Files:** `mods/session-picker/mod.json` and `mods/session-picker/main.js`; `keys.json` with `{"global": {"cmd-shift-o": "mod.open:session-picker"}}`.
- **mod.json:** `"place": "none"`, `"title": "Sessions"`, `"overlay": {"kind": "dialog", "width": 520}`, and one `palette` entry: title "Sessions: open or create a core session", command `mod.open`, args `{"name": "session-picker"}`, words "session sessions core hc window switch new open".
- **main.js:** a `View` subclass (default export). Imports: `View`, `div` from `gpui-kit`; `v_flex`, `h_flex`, `InputState`, `Input` from `gpui-base`; `exec`, `home`, `appHome`, `theme`, `props`, `closeOverlay`, `checking`, `window` from `herdr`. Linux = `window()?.platform === "linux"`; every script gets `linux` or an empty string as its last argument. Close with `closeOverlay(props().overlay)`. In `checking()` mode, do not run any program.
- **State:** loaded data (or null), set of sessions with a window, filter text, selected index, busy session name, message, focus handle, `InputState` with `change` and `submit` handlers.
- **Probe** (`exec("/bin/sh", ["-c", PROBE, "sh", appHome(), linux ? "linux" : ""])`): prints `key<TAB>value` lines:
  - `self`: the Herdr program path (the shell's parent). macOS: `ps -o comm= -p $PPID`; used to find `Herdr.app` (strip `/Contents/MacOS/<name>`). Linux: `${APPIMAGE:-$(readlink /proc/$PPID/exe)}` (`ps` shows only a short name there; an AppImage runs from a temporary mount). Also used to run `<self> status`.
  - `session` = `${HC_SESSION-}`; trim it, empty means `default`.
  - `src` = `cd "$1/mods/session-picker" && pwd -P`: the mod's real folder, for new links.
  - `defhome` = `${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app`.
  - `root` = `${XDG_STATE_HOME:-$HOME/.local/state}/herdr-core`.
  - one `dir` line per folder in `root` (the sessions);
  - one `lock` line per open `core.lock`. macOS: `lsof -F n -- "$root"/*/core.lock`. Linux: `readlink` of every `/proc/[0-9]*/fd/*`, keep targets that match `"$root"/*/core.lock`, `sort -u`. A session runs if `<root>/<name>/core.lock` is in that list.
- **Window check:** `exec("/usr/bin/env", ["HERDR_APP_HOME=<home>", self, "status"])`; exit code 0 = a window is open.
- **Window PID:** in a small `sh` loop that can wait. macOS: `lsof -t <home>/herdr-app.sock`, first line. Linux: the inode (column 7) of the `/proc/net/unix` line whose path (column 8) is the socket, then the first `/proc/<pid>/fd/*` link to `socket:[<inode>]`.
- **Switch (Linux):** `wmctrl -lp`, the first window id whose PID column is the target, then `wmctrl -ia <id>`. Exit 3 without `wmctrl`, 4 without a window.
- **Switch (macOS):** `osascript -l JavaScript -e <script> <targetPid> <selfPid>`. The script: `ObjC.import("AppKit")`, `NSRunningApplication.runningApplicationWithProcessIdentifier`, `unhide`, `activateWithOptions(NSApplicationActivateAllWindows)`, then `hide` on this window's app. It returns `true` on success.
- **Name check** (same as herdr-core `paths.rs`): trim; not empty; not `.` or `..`; no characters in `\u0000-\u001f`, `\u007f-\u009f` or `/ \ : * ? " < > |`; and the UTF-8 length of `<root>/<name>/<name>.holder.sock` plus 9 (a dot and an 8-character holder id) must be at most 103 bytes on macOS (`sun_path` 104 minus the NUL) and 107 bytes on Linux (108 minus the NUL).
- **Programs run:** `/bin/sh`, `/usr/bin/env`, the Herdr program; macOS: `ps`, `/usr/sbin/lsof`, `/usr/bin/open`, `/usr/bin/osascript`; Linux: `awk`, `readlink`, `sort`, `setsid` or `nohup`, `wmctrl` (optional). No network.

## Watch out

- **Do not probe with `hc`.** `hc server status` (and other `hc` calls) start a stopped core. Check who holds `core.lock` open (`lsof` on macOS, `/proc/*/fd` on Linux) to see if a core runs.
- **Focus:** Herdr's own "raise" does not take focus on macOS 14 and later, because macOS ignores a background app that asks for focus. Mods cannot run `app.hide` (native menu only). AppKit by PID through `osascript` does both.
- **Hide only after the target is in front.** For a new window, wait for its socket first. Otherwise a failed start leaves no visible window.
- **Window detection depends on the home naming.** A window started with another `HERDR_APP_HOME` is not found, and the picker can start a second window for its session.
- **The name check** ignores `XDG_RUNTIME_DIR`, `HC_SOCKET` and a `socket` in the core config. It assumes the holder socket sits in the session's state folder.
- **The session list** is the folders in the state folder. A session that never started is not listed.
- **Symlinked homes:** Herdr writes `keys.json` and `settings.json` through the symlink, so all linked windows share keys and settings (zoom included).
- **Hot reload:** Herdr watches the app home, not the folder behind a symlinked mod. A window can keep the old code until the dialog opens again or the window restarts.
- **`herdr-app check`** warns that the 600ms focus timer never settles. The check still passes.
- A new app home shows Herdr's welcome screen on its first start.
- **A Linux child inherits this window's environment** (`open` on macOS starts clean): override `HERDR_APP_HOME` and `HC_SESSION`, and remove `GH_CONFIG_DIR` unless the new session has its own folder. Start it with `setsid` and redirect all output, or `exec` waits or the child dies with this window.
- **Linux focus:** `wmctrl` works only on X11. On Wayland nothing can raise another window, so the picker says so and the person switches.
- **Linux `ps -o comm=`** gives a short name, not the path: read `/proc/$PPID/exe`.
- Linux was tested only with these scripts in a container, not in a real Herdr Linux window. Windows is not supported.

## Done when

1. `HERDR_APP_HOME=<home> herdr-app check <home>/mods/session-picker` passes.
2. `cmd-shift-o` and the palette entry "Sessions" open the dialog; Esc and the Esc button close it.
3. The list shows exactly the folders in `${XDG_STATE_HOME:-~/.local/state}/herdr-core/`, sorted by name.
4. The current session shows "this window"; sessions with a running core show "●" and "core running"; stopped ones "○" and "core stopped"; sessions with an open window show "window open".
5. Enter on the current session shows "This window already shows <name>." and opens nothing.
6. Enter on a session without a window starts a new Herdr window with `HERDR_APP_HOME=~/.herdr-app-<name>` and `HC_SESSION=<name>`; that home gets the mod symlink and the `keys.json`/`settings.json` symlinks; on macOS the old window hides after the new one is up; on Linux both stay open.
7. Enter on a session with a window shows that window (macOS: and hides the current one; Linux: with `wmctrl` on X11, else a message), without starting a second window.
8. With a folder `~/.config/gh-<name>`, the new window has `GH_CONFIG_DIR` set to it; without one, it has no `GH_CONFIG_DIR`.
9. Typing a new valid name shows `New session “<name>”`; Enter starts a window for it, and the new session then appears in the list of every picker.
10. Typing `a/b` shows "Not a folder name. Use letters, digits, - _ ." and Enter does nothing; a very long name shows "Too long for the core's socket path. Use a shorter name.".
11. No core is started or stopped by just opening the dialog.
