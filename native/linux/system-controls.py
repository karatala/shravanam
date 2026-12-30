#!/usr/bin/env python3
"""OS I/O only. JSON lines connect the desktop session to the Bun playback owner."""
import ctypes
import ctypes.util
import hashlib
import json
import math
import os
import subprocess
import sys
import threading

def emit(value):
    sys.stdout.write(json.dumps(value, ensure_ascii=True, separators=(",", ":")) + "\n")
    sys.stdout.flush()

try:
    import gi
    gi.require_version("Gio", "2.0")
    from gi.repository import Gio, GLib
except ImportError:
    emit({"type": "error", "reason": "linux-dependencies"})
    raise SystemExit(1)

PATH = "/org/mpris/MediaPlayer2"
PLAYER = "org.mpris.MediaPlayer2.Player"
ROOT = "org.mpris.MediaPlayer2"
PORTAL = "org.freedesktop.portal.Desktop"
PORTAL_PATH = "/org/freedesktop/portal/desktop"
SHORTCUTS = "org.freedesktop.portal.GlobalShortcuts"
APP_ID = "org.karatala.shravanam"
XML = """<node>
<interface name="org.mpris.MediaPlayer2">
 <method name="Raise"/><method name="Quit"/>
 <property name="CanQuit" type="b" access="read"/><property name="CanRaise" type="b" access="read"/>
 <property name="HasTrackList" type="b" access="read"/><property name="Identity" type="s" access="read"/>
 <property name="DesktopEntry" type="s" access="read"/><property name="SupportedUriSchemes" type="as" access="read"/>
 <property name="SupportedMimeTypes" type="as" access="read"/>
</interface>
<interface name="org.mpris.MediaPlayer2.Player">
 <method name="Next"/><method name="Previous"/><method name="Pause"/><method name="PlayPause"/><method name="Stop"/><method name="Play"/>
 <method name="Seek"><arg name="Offset" type="x" direction="in"/></method>
 <method name="SetPosition"><arg name="TrackId" type="o" direction="in"/><arg name="Position" type="x" direction="in"/></method>
 <method name="OpenUri"><arg name="Uri" type="s" direction="in"/></method>
 <signal name="Seeked"><arg name="Position" type="x"/></signal>
 <property name="PlaybackStatus" type="s" access="read"/><property name="Rate" type="d" access="readwrite"/>
 <property name="Metadata" type="a{sv}" access="read"/><property name="Volume" type="d" access="readwrite"/>
 <property name="Position" type="x" access="read"/><property name="MinimumRate" type="d" access="read"/>
 <property name="MaximumRate" type="d" access="read"/><property name="CanGoNext" type="b" access="read"/>
 <property name="CanGoPrevious" type="b" access="read"/><property name="CanPlay" type="b" access="read"/>
 <property name="CanPause" type="b" access="read"/><property name="CanSeek" type="b" access="read"/>
 <property name="CanControl" type="b" access="read"/>
</interface></node>"""

class XKeyEvent(ctypes.Structure):
    _fields_ = [("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", ctypes.c_int), ("display", ctypes.c_void_p), ("window", ctypes.c_ulong), ("root", ctypes.c_ulong), ("subwindow", ctypes.c_ulong), ("time", ctypes.c_ulong), ("x", ctypes.c_int), ("y", ctypes.c_int), ("x_root", ctypes.c_int), ("y_root", ctypes.c_int), ("state", ctypes.c_uint), ("keycode", ctypes.c_uint), ("same_screen", ctypes.c_int)]

class XEvent(ctypes.Union):
    _fields_ = [("type", ctypes.c_int), ("key", XKeyEvent), ("pad", ctypes.c_long * 24)]

class XError(ctypes.Structure):
    _fields_ = [("type", ctypes.c_int), ("display", ctypes.c_void_p), ("resource", ctypes.c_ulong), ("serial", ctypes.c_ulong), ("error_code", ctypes.c_ubyte), ("request_code", ctypes.c_ubyte), ("minor_code", ctypes.c_ubyte)]

class XModifierMap(ctypes.Structure):
    _fields_ = [("max_keypermod", ctypes.c_int), ("modifiermap", ctypes.POINTER(ctypes.c_ubyte))]

class X11:
    def __init__(self, action):
        self.action = action
        self.display = None
        self.bindings = {}
        self.pressed = set()
        self.error = False
        self.lock_mask = 2
        if os.environ.get("XDG_SESSION_TYPE") == "wayland" or os.environ.get("WAYLAND_DISPLAY"):
            return
        try:
            self.lib = ctypes.CDLL(ctypes.util.find_library("X11") or "libX11.so.6")
            self.lib.XOpenDisplay.argtypes = [ctypes.c_char_p]
            self.lib.XOpenDisplay.restype = ctypes.c_void_p
            self.display = self.lib.XOpenDisplay(None)
            if not self.display:
                return
            self.lib.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
            self.lib.XDefaultRootWindow.restype = ctypes.c_ulong
            self.root = self.lib.XDefaultRootWindow(self.display)
            self.lib.XStringToKeysym.argtypes = [ctypes.c_char_p]
            self.lib.XStringToKeysym.restype = ctypes.c_ulong
            self.lib.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
            self.lib.XKeysymToKeycode.restype = ctypes.c_ubyte
            self.lib.XGrabKey.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_uint, ctypes.c_ulong, ctypes.c_int, ctypes.c_int, ctypes.c_int]
            self.lib.XUngrabKey.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_uint, ctypes.c_ulong]
            self.lib.XSync.argtypes = [ctypes.c_void_p, ctypes.c_int]
            self.lib.XPending.argtypes = [ctypes.c_void_p]
            self.lib.XNextEvent.argtypes = [ctypes.c_void_p, ctypes.POINTER(XEvent)]
            self.lib.XCloseDisplay.argtypes = [ctypes.c_void_p]
            self.handler = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.POINTER(XError))(self.on_error)
            self.lib.XSetErrorHandler.argtypes = [ctypes.c_void_p]
            self.lib.XSetErrorHandler(ctypes.cast(self.handler, ctypes.c_void_p))
            self.lib.XGetModifierMapping.argtypes = [ctypes.c_void_p]
            self.lib.XGetModifierMapping.restype = ctypes.POINTER(XModifierMap)
            self.lib.XFreeModifiermap.argtypes = [ctypes.POINTER(XModifierMap)]
            modifiers = self.lib.XGetModifierMapping(self.display)
            if modifiers:
                num = self.lib.XKeysymToKeycode(self.display, self.lib.XStringToKeysym(b"Num_Lock"))
                for index in range(8 * modifiers.contents.max_keypermod):
                    if modifiers.contents.modifiermap[index] == num:
                        self.lock_mask |= 1 << (index // modifiers.contents.max_keypermod)
                self.lib.XFreeModifiermap(modifiers)
            self.lib.XkbSetDetectableAutoRepeat.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.POINTER(ctypes.c_int)]
            supported = ctypes.c_int()
            self.lib.XkbSetDetectableAutoRepeat(self.display, 1, ctypes.byref(supported))
            try:
                self.dpms = ctypes.CDLL(ctypes.util.find_library("Xext") or "libXext.so.6")
                self.dpms.DPMSInfo.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_ushort), ctypes.POINTER(ctypes.c_int)]
                self.dpms.DPMSCapable.argtypes = [ctypes.c_void_p]
            except OSError:
                self.dpms = None
        except (OSError, AttributeError):
            self.close()

    def on_error(self, display, error):
        self.error = True
        return 0

    def configure(self, shortcuts):
        if not self.display:
            return []
        self.lib.XUngrabKey(self.display, 0, 1 << 15, self.root)
        self.bindings.clear()
        self.pressed.clear()
        result = []
        masks = [mask for mask in range(256) if mask & ~self.lock_mask == 0]
        names = {32: "space", 37: "Left", 38: "Up", 39: "Right", 40: "Down", 36: "Home", 35: "End", 33: "Page_Up", 34: "Page_Down"}
        for shortcut in shortcuts:
            key = shortcut["virtualKey"]
            name = names.get(key, "F" + str(key - 111) if 112 <= key <= 135 else chr(key).lower())
            code = self.lib.XKeysymToKeycode(self.display, self.lib.XStringToKeysym(name.encode("ascii")))
            flags = shortcut["modifiers"]
            modifiers = (4 if flags & 2 else 0) | (8 if flags & 1 else 0) | (1 if flags & 4 else 0) | (64 if flags & 8 else 0)
            self.error = False
            if code:
                for mask in masks:
                    self.lib.XGrabKey(self.display, code, modifiers | mask, self.root, 0, 1, 1)
                self.lib.XSync(self.display, 0)
            accepted = bool(code) and not self.error
            if accepted:
                self.bindings[(code, modifiers)] = shortcut["action"]
            else:
                for mask in masks:
                    self.lib.XUngrabKey(self.display, code, modifiers | mask, self.root)
            result.append(dict(shortcut, registered=accepted))
        return result

    def poll(self):
        if not self.display:
            return
        while self.lib.XPending(self.display):
            event = XEvent()
            self.lib.XNextEvent(self.display, ctypes.byref(event))
            key = (event.key.keycode, event.key.state & ~self.lock_mask)
            if event.type == 3:
                self.pressed.discard(key)
            if event.type == 2 and key in self.bindings and key not in self.pressed:
                self.pressed.add(key)
                self.action(self.bindings[key])

    def display_off(self):
        if not self.display or not self.dpms or not self.dpms.DPMSCapable(self.display):
            return None
        level, enabled = ctypes.c_ushort(), ctypes.c_int()
        return level.value == 3 if self.dpms.DPMSInfo(self.display, ctypes.byref(level), ctypes.byref(enabled)) and enabled.value else None

    def close(self):
        if self.display:
            self.lib.XUngrabKey(self.display, 0, 1 << 15, self.root)
            self.lib.XCloseDisplay(self.display)
            self.display = None

def output_removed(previous, current, names):
    """previous and current are (sink name, active port). True when the sink is gone or its headphones were unplugged."""
    if not previous or not previous[0]:
        return False
    if previous[0] not in names:
        return True
    headphones = lambda port: "headphone" in (port or "").lower() or "headset" in (port or "").lower()
    return current is not None and current[0] == previous[0] and headphones(previous[1]) and not headphones(current[1])

class AudioOutput:
    """Watches PulseAudio or PipeWire through pactl. Without pactl the player does not learn about unplugged headphones."""
    def __init__(self, removed):
        self.removed = removed
        self.output = None
        self.process = None
        self.pending = False
        try:
            self.output = self.read()[0]
            self.process = Gio.Subprocess.new(["pactl", "subscribe"], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE)
            self.lines = Gio.DataInputStream.new(self.process.get_stdout_pipe())
            self.wait()
        except (GLib.Error, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
            self.close()

    def read(self):
        ask = lambda *command: json.loads(subprocess.run(["pactl", "--format=json"] + list(command), capture_output=True, check=True, timeout=2).stdout)
        name = ask("info").get("default_sink_name")
        ports = {sink["name"]: sink.get("active_port") for sink in ask("list", "sinks")}
        return (name, ports.get(name)), ports

    def wait(self):
        self.lines.read_line_async(GLib.PRIORITY_DEFAULT, None, self.line)

    def line(self, stream, result, *unused):
        try:
            value = stream.read_line_finish_utf8(result)[0]
        except GLib.Error:
            value = None
        if value is None or not self.process:
            return
        if not self.pending and any(word in value for word in [" on sink #", " on server", " on card #"]):
            self.pending = True
            GLib.timeout_add(150, self.check)
        self.wait()

    def check(self):
        self.pending = False
        try:
            current, ports = self.read()
        except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
            return False
        if output_removed(self.output, current, ports):
            self.removed()
        self.output = current
        return False

    def close(self):
        process, self.process = self.process, None
        if process:
            process.force_exit()

class Helper:
    def __init__(self):
        self.loop = GLib.MainLoop()
        self.connection = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        self.connection.connect("closed", lambda *args: self.close())
        self.state = {"available": False, "position": 0, "duration": 0, "paused": True, "speed": 1, "volume": 100, "title": "Shravanam", "id": ""}
        self.shortcuts = []
        self.media_enabled = True
        self.portal_session = None
        self.portal_sequence = 0
        self.portal_generation = 0
        self.closed = False
        self.previous_device = None
        self.session = None
        self.display_proxy = None
        self.capabilities = {"media": True, "shortcuts": "none", "screenLock": False, "displayPower": False, "activity": True}
        self.connection.signal_subscribe("org.freedesktop.DBus", "org.freedesktop.DBus", "NameOwnerChanged", "/org/freedesktop/DBus", PORTAL, Gio.DBusSignalFlags.NONE, self.portal_owner_changed)
        self.x11 = X11(lambda action: self.action(action, origin="shortcut"))
        for interface in Gio.DBusNodeInfo.new_for_xml(XML).interfaces:
            self.connection.register_object(PATH, interface, self.method, self.get_property, self.set_property)
        self.name = Gio.bus_own_name_on_connection(self.connection, "org.mpris.MediaPlayer2.shravanam.instance" + str(os.getpid()), Gio.BusNameOwnerFlags.NONE, None, None)
        try:
            bus = Gio.bus_get_sync(Gio.BusType.SYSTEM, None)
            path = bus.call_sync("org.freedesktop.login1", "/org/freedesktop/login1", "org.freedesktop.login1.Manager", "GetSessionByPID", GLib.Variant("(u)", (os.getpid(),)), GLib.VariantType.new("(o)"), Gio.DBusCallFlags.NONE, 3000, None).unpack()[0]
            self.session = Gio.DBusProxy.new_sync(bus, Gio.DBusProxyFlags.NONE, None, "org.freedesktop.login1", path, "org.freedesktop.login1.Session", None)
        except GLib.Error:
            pass
        if not self.x11.display:
            try:
                self.display_proxy = Gio.DBusProxy.new_sync(self.connection, Gio.DBusProxyFlags.DO_NOT_AUTO_START, None, "org.gnome.Mutter.DisplayConfig", "/org/gnome/Mutter/DisplayConfig", "org.gnome.Mutter.DisplayConfig", None)
            except GLib.Error:
                pass
        self.audio_output = AudioOutput(lambda: emit({"type": "output-removed"}))
        GLib.timeout_add(25, self.poll_keys)
        GLib.timeout_add_seconds(1, self.device)
        emit({"type": "ready", "capabilities": self.capabilities})
        self.device()

    def action(self, action, **values):
        emit(dict(type="action", action=action, **values))

    def track(self):
        return "/org/mpris/MediaPlayer2/track/" + hashlib.sha256(self.state.get("id", "").encode()).hexdigest()

    def properties(self, interface):
        if interface == ROOT:
            return {"CanQuit": GLib.Variant("b", False), "CanRaise": GLib.Variant("b", True), "HasTrackList": GLib.Variant("b", False), "Identity": GLib.Variant("s", "Shravanam"), "DesktopEntry": GLib.Variant("s", APP_ID), "SupportedUriSchemes": GLib.Variant("as", []), "SupportedMimeTypes": GLib.Variant("as", [])}
        available = self.media_enabled and self.state.get("available", False)
        metadata = {"mpris:trackid": GLib.Variant("o", self.track()), "xesam:title": GLib.Variant("s", self.state.get("title", "Shravanam")), "mpris:length": GLib.Variant("x", int(self.state.get("duration", 0) * 1000000))} if available else {}
        result = {"PlaybackStatus": GLib.Variant("s", "Stopped" if not available else "Paused" if self.state.get("paused") else "Playing"), "Rate": GLib.Variant("d", float(self.state.get("speed", 1))), "Metadata": GLib.Variant("a{sv}", metadata), "Volume": GLib.Variant("d", float(self.state.get("volume", 100)) / 100), "Position": GLib.Variant("x", int(self.state.get("position", 0) * 1000000)), "MinimumRate": GLib.Variant("d", 0.25), "MaximumRate": GLib.Variant("d", 3.0)}
        for name in ["CanGoNext", "CanGoPrevious", "CanPlay", "CanPause", "CanSeek", "CanControl"]:
            result[name] = GLib.Variant("b", bool(available))
        return result

    def get_property(self, connection, sender, path, interface, name, *unused):
        return self.properties(interface).get(name)

    def set_property(self, connection, sender, path, interface, name, value, *unused):
        number = value.unpack()
        if not self.media_enabled or not self.state.get("available") or not isinstance(number, (int, float)) or not math.isfinite(number):
            return False
        if name == "Rate" and 0.25 <= number <= 3:
            self.action("speed", value=number)
            return True
        if name == "Volume" and self.state.get("volumeSupported"):
            self.action("volume", value=max(0, min(1, number)) * 100)
            return True
        return False

    def method(self, connection, sender, path, interface, method, parameters, invocation, *unused):
        values = parameters.unpack()
        if not self.media_enabled:
            invocation.return_dbus_error("org.mpris.MediaPlayer2.Error.NotSupported", "Media controls are disabled in Shravanam.")
            return
        if method == "Raise":
            self.action("open")
        elif method in ["Next", "Previous", "Pause", "PlayPause", "Stop", "Play"]:
            if self.state.get("available"):
                self.action({"Next": "next", "Previous": "previous", "Pause": "pause", "PlayPause": "toggle", "Stop": "stop", "Play": "play"}[method])
        elif method == "Seek" and self.state.get("available"):
            self.action("seek-relative", offset=values[0] / 1000000)
        elif method == "SetPosition" and self.state.get("available"):
            if values[0] == self.track() and 0 <= values[1] <= self.state.get("duration", 0) * 1000000:
                self.action("seek", position=values[1] / 1000000)
        else:
            invocation.return_dbus_error("org.mpris.MediaPlayer2.Error.NotSupported", "Use Shravanam to open files or quit.")
            return
        invocation.return_value(None)

    def update(self, state):
        previous = self.state
        self.state = state
        changed = {name: value for name, value in self.properties(PLAYER).items() if name != "Position" and (name == "Metadata" or value != self.property_before(previous, name))}
        if changed:
            self.connection.emit_signal(None, PATH, "org.freedesktop.DBus.Properties", "PropertiesChanged", GLib.Variant("(sa{sv}as)", (PLAYER, changed, [])))
        expected = previous.get("position", 0) + (0 if previous.get("paused", True) else previous.get("speed", 1))
        if previous.get("id") == state.get("id") and abs(state.get("position", 0) - expected) > 2:
            self.connection.emit_signal(None, PATH, PLAYER, "Seeked", GLib.Variant("(x)", (int(state.get("position", 0) * 1000000),)))

    def property_before(self, previous, name):
        current = self.state
        self.state = previous
        value = self.properties(PLAYER).get(name)
        self.state = current
        return value

    def configured(self, registered, cause=None):
        emit({"type": "configured", "shortcuts": registered, "cause": cause})

    def configure(self, shortcuts):
        self.portal_generation += 1
        self.close_portal()
        self.shortcuts = shortcuts[:16]
        if self.x11.display:
            self.capabilities["shortcuts"] = "native"
            self.configured(self.x11.configure(self.shortcuts))
        elif self.shortcuts:
            self.capabilities["shortcuts"] = "portal"
            self.configured([dict(shortcut, registered=False) for shortcut in self.shortcuts], "pending")
            GLib.idle_add(self.setup_portal)
        else:
            self.capabilities["shortcuts"] = "portal"
            self.configured([])
        emit({"type": "capabilities", "capabilities": self.capabilities})

    def portal_request(self, method, parameters, token, callback):
        peer = self.connection.get_unique_name().lstrip(":").replace(".", "_")
        path = "/org/freedesktop/portal/desktop/request/" + peer + "/" + token
        subscription = None
        finished = False
        def finish(result):
            nonlocal finished
            if finished:
                return
            finished = True
            if subscription is not None:
                self.connection.signal_unsubscribe(subscription)
            callback(result)
        def response(connection, sender, signal_path, interface, signal, values, *unused):
            code, result = values.unpack()
            finish(result if code == 0 else None)
        subscription = self.connection.signal_subscribe(PORTAL, "org.freedesktop.portal.Request", "Response", path, None, Gio.DBusSignalFlags.NONE, response)
        def returned(connection, result, *unused):
            try:
                returned_path = connection.call_finish(result).unpack()[0]
                if returned_path != path:
                    finish(None)
            except GLib.Error:
                finish(None)
        self.connection.call(PORTAL, PORTAL_PATH, SHORTCUTS, method, parameters, GLib.VariantType.new("(o)"), Gio.DBusCallFlags.NONE, 5000, None, returned)
        def timeout():
            if not finished:
                self.connection.call(PORTAL, path, "org.freedesktop.portal.Request", "Close", None, None, Gio.DBusCallFlags.NONE, 1000, None, None)
                finish(None)
            return False
        GLib.timeout_add_seconds(120, timeout)

    def setup_portal(self):
        if not self.shortcuts:
            return False
        self.portal_generation += 1
        generation = self.portal_generation
        self.close_portal()
        try:
            # A real installed .desktop entry is required; never manufacture a foreign app identity.
            self.connection.call_sync(PORTAL, PORTAL_PATH, "org.freedesktop.host.portal.Registry", "Register", GLib.Variant("(sa{sv})", (APP_ID, {})), None, Gio.DBusCallFlags.NONE, 3000, None)
        except GLib.Error:
            pass  # Older portals derive the identity from the process session instead.
        self.portal_sequence += 1
        token = "shravanam" + str(self.portal_sequence)
        def created(result):
            if self.closed or generation != self.portal_generation:
                return
            if not result or not isinstance(result.get("session_handle"), str):
                self.portal_failed()
                return
            self.portal_session = result["session_handle"]
            self.portal_sequence += 1
            bind_token = "shravanam" + str(self.portal_sequence)
            preferred = []
            names = {32: "space", 37: "Left", 38: "Up", 39: "Right", 40: "Down", 36: "Home", 35: "End", 33: "Page_Up", 34: "Page_Down"}
            for shortcut in self.shortcuts:
                key = shortcut["virtualKey"]
                name = names.get(key, "F" + str(key - 111) if 112 <= key <= 135 else chr(key))
                flags = shortcut["modifiers"]
                trigger = "+".join([name for bit, name in [(2, "CTRL"), (1, "ALT"), (4, "SHIFT"), (8, "LOGO")] if flags & bit] + [name])
                preferred.append((shortcut["action"], {"description": GLib.Variant("s", "Shravanam: " + shortcut["action"]), "preferred_trigger": GLib.Variant("s", trigger)}))
            def bound(response):
                if self.closed or generation != self.portal_generation:
                    return
                if response is None:
                    self.portal_failed()
                    return
                accepted = [item[0] for item in response.get("shortcuts", [])]
                self.configured([dict(shortcut, registered=shortcut["action"] in accepted) for shortcut in self.shortcuts], "portal")
            self.portal_request("BindShortcuts", GLib.Variant("(oa(sa{sv})sa{sv})", (self.portal_session, preferred, "", {"handle_token": GLib.Variant("s", bind_token)})), bind_token, bound)
        self.portal_request("CreateSession", GLib.Variant("(a{sv})", ({"handle_token": GLib.Variant("s", token), "session_handle_token": GLib.Variant("s", token)},)), token, created)
        if not hasattr(self, "portal_signal"):
            self.portal_signal = self.connection.signal_subscribe(PORTAL, SHORTCUTS, "Activated", PORTAL_PATH, None, Gio.DBusSignalFlags.NONE, self.portal_activated)
            self.connection.signal_subscribe(PORTAL, SHORTCUTS, "ShortcutsChanged", PORTAL_PATH, None, Gio.DBusSignalFlags.NONE, self.portal_shortcuts_changed)
            self.connection.signal_subscribe(PORTAL, "org.freedesktop.portal.Session", "Closed", None, None, Gio.DBusSignalFlags.NONE, self.portal_session_closed)
        return False

    def portal_activated(self, connection, sender, path, interface, signal, parameters, *unused):
        session, action, timestamp, options = parameters.unpack()
        if session == self.portal_session and any(shortcut["action"] == action for shortcut in self.shortcuts):
            self.action(action, origin="shortcut")

    def portal_failed(self):
        self.capabilities["shortcuts"] = "none"
        self.configured([dict(shortcut, registered=False) for shortcut in self.shortcuts], "portal")
        emit({"type": "capabilities", "capabilities": self.capabilities})

    def portal_shortcuts_changed(self, connection, sender, path, interface, signal, parameters, *unused):
        session, shortcuts = parameters.unpack()
        if not self.closed and session == self.portal_session:
            accepted = [item[0] for item in shortcuts]
            self.configured([dict(shortcut, registered=shortcut["action"] in accepted) for shortcut in self.shortcuts], "portal")

    def portal_session_closed(self, connection, sender, path, interface, signal, parameters, *unused):
        if not self.closed and path == self.portal_session:
            self.portal_generation += 1
            self.portal_session = None
            self.portal_failed()

    def portal_owner_changed(self, connection, sender, path, interface, signal, parameters, *unused):
        name, previous, current = parameters.unpack()
        if name != PORTAL or self.closed or self.x11.display or not self.shortcuts:
            return
        self.portal_generation += 1
        self.portal_session = None
        if current:
            self.setup_portal()
        else:
            self.portal_failed()

    def close_portal(self):
        if self.portal_session:
            session = self.portal_session
            self.portal_session = None
            try:
                self.connection.call(PORTAL, session, "org.freedesktop.portal.Session", "Close", None, None, Gio.DBusCallFlags.NONE, 1000, None, None)
            except GLib.Error:
                pass

    def poll_keys(self):
        self.x11.poll()
        return True

    def device(self):
        locked, display_off = None, self.x11.display_off()
        if self.session and self.session.get_name_owner():
            value = self.session.get_cached_property("LockedHint")
            locked = value.unpack() if value is not None else None
        if display_off is None and self.display_proxy and self.display_proxy.get_name_owner():
            value = self.display_proxy.get_cached_property("PowerSaveMode")
            mode = value.unpack() if value is not None else -1
            if mode in [0, 1, 2, 3]:
                display_off = mode == 3
        current = (locked, display_off)
        if current != self.previous_device:
            previous = self.previous_device
            self.previous_device = current
            emit({"type": "device", "sessionLocked": locked, "displayOff": display_off, "activity": previous is not None and (locked is False or display_off is False)})
            self.capabilities["screenLock"] = isinstance(locked, bool)
            self.capabilities["displayPower"] = isinstance(display_off, bool)
            emit({"type": "capabilities", "capabilities": self.capabilities})
        return True

    def receive(self, message):
        if message.get("type") == "quit":
            self.close()
        elif message.get("type") == "configure":
            enabled = message.get("mediaEnabled", True) is True
            if enabled != self.media_enabled:
                self.media_enabled = enabled
                if self.name:
                    Gio.bus_unown_name(self.name)
                    self.name = None
                if enabled:
                    self.name = Gio.bus_own_name_on_connection(self.connection, "org.mpris.MediaPlayer2.shravanam.instance" + str(os.getpid()), Gio.BusNameOwnerFlags.NONE, None, None)
            self.configure(message.get("shortcuts", []))
        elif message.get("type") == "state":
            self.update(message)
        return False

    def close(self):
        if self.closed:
            return False
        self.closed = True
        self.close_portal()
        self.audio_output.close()
        self.x11.close()
        if self.name:
            Gio.bus_unown_name(self.name)
        self.loop.quit()
        return False

def main():
    helper = Helper()
    def read():
        try:
            while True:
                line = sys.stdin.buffer.readline(65537)
                if not line or len(line) > 65536:
                    break
                message = json.loads(line.decode("utf-8"))
                if not isinstance(message, dict):
                    break
                GLib.idle_add(helper.receive, message)
        except (ValueError, UnicodeError):
            pass
        GLib.idle_add(helper.close)
    threading.Thread(target=read, daemon=True).start()
    helper.loop.run()

if __name__ == "__main__":
    try:
        main()
    except Exception as failure:
        print(str(failure), file=sys.stderr)
        emit({"type": "error", "reason": "linux-session"})
        raise SystemExit(1)
