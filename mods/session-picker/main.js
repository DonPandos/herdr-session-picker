// Session picker: a dialog that lists the herdr-core sessions on this computer and opens
// one in its own Herdr window. One window talks to one core session (HC_SESSION, fixed at
// start), with its own app home (~/.herdr-app-<session>; "default" uses the default home).
// Opened by mod.open:session-picker (keys.json) or "Sessions" in the command palette.
// Runs on macOS and Linux (window().platform); Linux replaces open, lsof and AppKit with
// /proc, a detached start and wmctrl. Guide and limits: README.md at https://github.com/DonPandos/herdr-session-picker

import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { exec, home, appHome, theme, props, closeOverlay, checking, window } from "herdr";

const MOD = "session-picker";
// why: herdr-core refuses a session whose holder socket path is longer than sun_path allows
// (macOS 104 bytes, Linux 108, minus the NUL); see herdr-core paths.rs Paths::from_env.
const maxSocketPath = () => (linux() ? 107 : 103);
const linux = () => window()?.platform === "linux";

// Read-only facts, one "key<TAB>value" per line. $1 is this window's app home, $2 is "linux" or "".
// why: on Linux, ps shows only a short name, so the program path comes from /proc; an AppImage
// runs from a temporary mount, so its own file ($APPIMAGE) is the program to start again.
const PROBE = `
if [ "$2" = linux ]; then
  printf 'self\\t%s\\n' "\${APPIMAGE:-$(readlink "/proc/$PPID/exe")}"
else
  printf 'self\\t%s\\n' "$(ps -o comm= -p $PPID)"
fi
printf 'session\\t%s\\n' "\${HC_SESSION-}"
printf 'src\\t%s\\n' "$(cd "$1/mods/${MOD}" 2>/dev/null && pwd -P)"
printf 'defhome\\t%s\\n' "\${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app"
root="\${XDG_STATE_HOME:-$HOME/.local/state}/herdr-core"
printf 'root\\t%s\\n' "$root"
for d in "$root"/*/; do
  [ -d "$d" ] || continue
  n=\${d%/}
  printf 'dir\\t%s\\n' "\${n##*/}"
done
if [ "$2" = linux ]; then
  for f in /proc/[0-9]*/fd/*; do
    l=$(readlink "$f" 2>/dev/null) || continue
    case "$l" in "$root"/*/core.lock) printf 'lock\\t%s\\n' "$l" ;; esac
  done | sort -u
else
  /usr/sbin/lsof -F n -- "$root"/*/core.lock 2>/dev/null | awk '/^n/ { print "lock\\t" substr($0, 2) }'
fi
true
`;

// why: macOS 14+ ignores a background window asking for focus itself (Herdr's own "raise"
// message), and mods cannot run app.hide (native menu only). AppKit by PID works for both.
// argv: target window PID, then this window's PID (hidden after the target is in front).
const SWITCH = `function run(argv) {
  ObjC.import("AppKit");
  const find = (pid) => $.NSRunningApplication.runningApplicationWithProcessIdentifier(parseInt(pid, 10));
  const target = find(argv[0]);
  if (target.isNil()) return false;
  target.unhide;
  if (!target.activateWithOptions($.NSApplicationActivateAllWindows)) return false;
  const self = argv[1] ? find(argv[1]) : null;
  if (self && !self.isNil() && argv[1] !== argv[0]) self.hide;
  return true;
}`;

// Prints the PID of the process that serves socket $1, waiting up to $2 half-seconds for it.
// $3 is "linux" or "". Linux: the socket's inode from /proc/net/unix, then the process whose fd
// links to socket:[inode].
const WAIT_PID = `
owner() {
  if [ "$1" = linux ]; then
    ino=$(awk -v s="$2" '$8 == s { print $7; exit }' /proc/net/unix 2>/dev/null)
    [ -n "$ino" ] || return 0
    for f in /proc/[0-9]*/fd/*; do
      if [ "$(readlink "$f" 2>/dev/null)" = "socket:[$ino]" ]; then
        f=\${f#/proc/}; echo "\${f%%/*}"; return 0
      fi
    done
  else
    /usr/sbin/lsof -t "$2" 2>/dev/null | head -n 1
  fi
}
i=0
while [ "$i" -le "$2" ]; do
  p=$(owner "$3" "$1")
  [ -n "$p" ] && { echo "$p"; exit 0; }
  i=$((i + 1)); sleep 0.5
done
exit 1
`;

async function windowPid(home, waitHalfSeconds = 0) {
  const r = await exec("/bin/sh", ["-c", WAIT_PID, "sh", `${home}/herdr-app.sock`, String(waitHalfSeconds), linux() ? "linux" : ""], { timeout: 20000 });
  const pid = r.stdout.trim();
  return /^\d+$/.test(pid) ? pid : null;
}

// Linux: activates the first window of PID $1 with wmctrl (X11 only). Exit 3: no wmctrl; 4: no window.
const SWITCH_LINUX = `
command -v wmctrl >/dev/null 2>&1 || exit 3
w=$(wmctrl -lp 2>/dev/null | awk -v p="$1" '$3 == p { print $1; exit }')
[ -n "$w" ] || exit 4
wmctrl -ia "$w"
`;

/** Shows the Herdr window that owns app home `target` and hides this window, so one window stays visible.
 *  On Linux it only brings the target to the front (with wmctrl), and this window stays. */
async function switchTo(target, waitHalfSeconds = 0) {
  const pid = await windowPid(target, waitHalfSeconds);
  if (!pid) throw new Error(`Cannot find the window process for ${target}.`);
  if (linux()) {
    const r = await exec("/bin/sh", ["-c", SWITCH_LINUX, "sh", pid], { timeout: 5000 });
    if (r.code !== 0) throw new Error(`The ${target} window is open, but this system cannot bring it to the front${r.code === 3 ? " (install wmctrl; X11 only)" : ""}. Switch to it yourself.`);
    return;
  }
  const self = (await windowPid(appHome()).catch(() => null)) ?? "";
  const r = await exec("/usr/bin/osascript", ["-l", "JavaScript", "-e", SWITCH, pid, self], { timeout: 5000 });
  if (r.code !== 0 || r.stdout.trim() !== "true") throw new Error(`Cannot switch to ${target}: ${r.stderr.trim() || r.stdout.trim()}`);
}

// Prepares an app home: $1 home, $2 mod source folder, $3 default home, $4 mod name.
// Only adds missing entries; never replaces a file that is already there.
const PREPARE = `
set -e
h=$1; src=$2; def=$3; mod=$4
mkdir -p "$h/mods"
if [ -n "$src" ] && [ ! -e "$h/mods/$mod" ] && [ ! -L "$h/mods/$mod" ]; then
  ln -s "$src" "$h/mods/$mod"
  echo "linked $h/mods/$mod"
fi
if [ "$h" != "$def" ]; then
  for f in keys.json settings.json; do
    if [ -e "$def/$f" ] && [ ! -e "$h/$f" ] && [ ! -L "$h/$f" ]; then
      ln -s "$def/$f" "$h/$f"
      echo "linked $h/$f"
    fi
  done
fi
`;

// Linux: starts the Herdr program $1 as its own detached process, with the environment changes
// that follow ("NAME=value" sets, "-u NAME" removes), so it outlives this window.
const LAUNCH_LINUX = `
exe=$1; shift
cd "$HOME" || cd /
if command -v setsid >/dev/null 2>&1; then
  setsid env "$@" "$exe" </dev/null >/dev/null 2>&1 &
else
  env "$@" nohup "$exe" </dev/null >/dev/null 2>&1 &
fi
`;

const utf8Length = (s) => [...s].reduce((n, c) => {
  const p = c.codePointAt(0);
  return n + (p < 0x80 ? 1 : p < 0x800 ? 2 : p < 0x10000 ? 3 : 4);
}, 0);

/** The same rules as herdr-core's session name check (paths.rs), plus its socket length limit. */
function checkName(raw, root) {
  const name = raw.trim();
  if (!name) return { name, error: "Type a name." };
  if (name === "." || name === ".." || /[\u0000-\u001f\u007f-\u009f/\\:*?"<>|]/u.test(name)) {
    return { name, error: "Not a folder name. Use letters, digits, - _ ." };
  }
  if (root && utf8Length(`${root}/${name}/${name}.holder.sock`) + 1 + 8 > maxSocketPath()) {
    return { name, error: "Too long for the core's socket path. Use a shorter name." };
  }
  return { name, error: null };
}

export default class SessionPicker extends View {
  init(_props, cx) {
    this.data = null;
    this.windows = new Set();
    this.filter = "";
    this.at = 0;
    this.busy = null;
    this.message = null;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: "Filter, or type a new session name…" });
    this.input.on("change", (_e, cx) => { this.filter = this.input.value(); this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.choose(this.rows()[this.at], cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    if (checking()) return;
    cx.spawn(async (cx) => this.load(cx));
  }

  async load(cx) {
    try {
      const r = await exec("/bin/sh", ["-c", PROBE, "sh", appHome(), linux() ? "linux" : ""], { timeout: 10000 });
      const d = { self: "", session: "", src: "", defhome: "", root: "", dirs: [], locks: [] };
      for (const line of r.stdout.split("\n")) {
        const tab = line.indexOf("\t");
        if (tab < 0) continue;
        const key = line.slice(0, tab), value = line.slice(tab + 1);
        if (key === "dir") d.dirs.push(value);
        else if (key === "lock") d.locks.push(value);
        else d[key] = value;
      }
      // why: the core trims HC_SESSION and treats empty as "default".
      d.session = d.session.trim() || "default";
      d.running = new Set(d.dirs.filter((n) => d.locks.includes(`${d.root}/${n}/core.lock`)));
      d.dirs.sort((a, b) => a.localeCompare(b));
      this.data = d;
      if (!this.filter) this.at = Math.max(0, d.dirs.findIndex((n) => n !== d.session));
      cx.notify();
      const others = d.dirs.filter((n) => n !== d.session);
      const open = await Promise.all(others.map((n) => this.hasWindow(n).catch(() => false)));
      this.windows = new Set(others.filter((_n, i) => open[i]));
    } catch (e) {
      this.message = `Cannot read sessions: ${e?.message ?? e}`;
    }
    cx.notify();
  }

  homeFor(name) {
    return name === "default" && this.data?.defhome ? this.data.defhome : `${home()}/.herdr-app-${name}`;
  }

  // A Herdr window answers on its app home's control socket.
  async hasWindow(name) {
    const r = await exec("/usr/bin/env", [`HERDR_APP_HOME=${this.homeFor(name)}`, this.data.self, "status"], { timeout: 5000 });
    return r.code === 0;
  }

  rows() {
    const d = this.data;
    if (!d) return [];
    const f = this.filter.trim().toLowerCase();
    const rows = d.dirs
      .filter((n) => !f || n.toLowerCase().includes(f))
      .map((n) => ({ kind: "session", name: n, current: n === d.session, running: d.running.has(n), window: this.windows.has(n) }));
    if (f && !d.dirs.includes(this.filter.trim())) {
      rows.push({ kind: "new", ...checkName(this.filter, d.root) });
    }
    return rows;
  }

  choose(row, cx) {
    if (!row || this.busy) return;
    if (row.kind === "new" && row.error) { this.message = row.error; cx.notify(); return; }
    if (row.current) { this.message = `This window already shows ${row.name}.`; cx.notify(); return; }
    this.busy = row.name;
    this.message = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.open(row.name);
        closeOverlay(props().overlay);
      } catch (e) {
        this.message = String(e?.message ?? e);
        this.busy = null;
        cx.notify();
      }
    });
  }

  async open(name) {
    const d = this.data;
    const target = this.homeFor(name);
    const onLinux = linux();
    const bundle = d.self.replace(/\/Contents\/MacOS\/[^/]+$/, "");
    if (!onLinux && !bundle.endsWith(".app")) throw new Error(`Cannot find Herdr.app from ${d.self || "this process"}.`);
    if (onLinux && !d.self.startsWith("/")) throw new Error(`Cannot find the Herdr program from ${d.self || "this process"}.`);
    if (await this.hasWindow(name).catch(() => false)) {
      await switchTo(target);
      return;
    }
    const prep = await exec("/bin/sh", ["-c", PREPARE, "sh", target, d.src, d.defhome, MOD], { timeout: 10000 });
    if (prep.code !== 0) throw new Error(`Cannot prepare ${target}: ${prep.stderr.trim()}`);
    const env = [`HERDR_APP_HOME=${target}`, `HC_SESSION=${name}`];
    // why: gh keeps one active account per config folder, so ~/.config/gh-<session> (if present)
    // gives this window, and the gh calls of its mods, its own GitHub login.
    const ghDir = `${home()}/.config/gh-${name}`;
    const hasGh = (await exec("/bin/sh", ["-c", 'test -d "$1"', "sh", ghDir], { timeout: 5000 })).code === 0;
    if (hasGh) env.push(`GH_CONFIG_DIR=${ghDir}`);
    if (onLinux) {
      // why: a Linux child inherits this window's environment (open on macOS starts clean), so
      // drop this window's GH_CONFIG_DIR unless the new session has its own.
      const r = await exec("/bin/sh", ["-c", LAUNCH_LINUX, "sh", d.self, ...(hasGh ? [] : ["-u", "GH_CONFIG_DIR"]), ...env], { timeout: 15000 });
      if (r.code !== 0) throw new Error(`Cannot start ${d.self}: ${r.stderr.trim() || r.code}`);
    } else {
      const r = await exec("/usr/bin/open", ["-n", "-a", bundle, ...env.flatMap((e) => ["--env", e])], { timeout: 15000 });
      if (r.code !== 0) throw new Error(`open failed: ${r.stderr.trim() || r.code}`);
    }
    // why: hide this window only once the new one serves its socket; if it never starts, this one stays.
    // On Linux a new window usually takes focus by itself, so a failed raise is not an error.
    await switchTo(target, 30).catch((e) => { if (!onLinux) throw e; });
  }

  key(e, cx) {
    const rows = this.rows();
    if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); return; }
    if (!rows.length) return;
    if (e.key === "down") this.at = (this.at + 1) % rows.length;
    else if (e.key === "up") this.at = (this.at + rows.length - 1) % rows.length;
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  row(t, r, on) {
    const base = h_flex().id(`sp-${r.kind}-${r.name}`).mx(4).px(10).h(34).flex_none().rounded(7).gap(10).items_center()
      .when(on, (el) => el.bg(t.hover))
      .on_click((_e, cx) => this.choose(r, cx));
    if (r.kind === "new") {
      return base.cursor_pointer().hover((s) => s.bg(t.hover))
        .child(div().w(12).text_color(t.muted).child("+"))
        .child(div().flex_1().truncate().text_color(r.error ? t.dim : t.foreground).child(`New session “${r.name}”`))
        .when(Boolean(r.error), (el) => el.child(div().text_size(11).text_color(t.blocked).child(r.error)));
    }
    const label = (text, color) => div().text_size(11).text_color(color).child(text);
    return base.when(!r.current, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
      .child(div().w(12).text_color(r.running ? t.ansi2 : t.dim).child(r.running ? "●" : "○"))
      .child(div().flex_1().truncate().text_color(r.current ? t.muted : t.foreground).when(r.current, (d) => d.font_semibold()).child(r.name))
      .when(r.current, (el) => el.child(label("this window", t.accent)))
      .when(r.window, (el) => el.child(label("window open", t.muted)))
      .child(label(r.running ? "core running" : "core stopped", t.dim));
  }

  render() {
    const t = theme();
    const rows = this.rows();
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const d = this.data;
    const hint = this.busy ? `Opening ${this.busy}…`
      : this.message ?? (d ? `This window: ${d.session}. Enter opens a session in a new window.` : checking() ? "" : "Reading sessions…");
    return v_flex().id("session-picker").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().min_h(0).p(18).gap(10).bg(t.popover).text_size(13).text_color(t.foreground)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Sessions"))
        .child(div().id("sp-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => closeOverlay(props().overlay)).child("Esc")))
      .child(h_flex().h(36).flex_none().px(10).items_center().rounded(9).border_1().border_color(t.accent).bg(t.background)
        .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground)))
      .child(div().text_size(11.5).text_color(this.message ? t.blocked : t.dim).child(hint))
      .child(v_flex().id("sp-list").max_h(340).overflow_y_scrollbar().gap(2).pb(4)
        .children(rows.map((r, i) => this.row(t, r, i === this.at))));
  }
}
