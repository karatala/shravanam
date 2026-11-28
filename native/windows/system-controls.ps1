$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Web.Extensions
$source = @'
using System;
using System.Collections;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Windows.Media;
using Windows.Media.Playback;

public sealed class ShravanamSystemControls : Form {
    [DllImport("user32.dll", SetLastError = true)] private static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool UnregisterHotKey(IntPtr window, int id);
    [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr RegisterPowerSettingNotification(IntPtr window, ref Guid setting, uint flags);
    [DllImport("user32.dll", SetLastError = true)] private static extern bool UnregisterPowerSettingNotification(IntPtr handle);
    [DllImport("wtsapi32.dll", SetLastError = true)] private static extern bool WTSRegisterSessionNotification(IntPtr window, uint flags);
    [DllImport("wtsapi32.dll", SetLastError = true)] private static extern bool WTSUnRegisterSessionNotification(IntPtr window);
    [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] private static extern bool WTSQuerySessionInformation(IntPtr server, int sessionId, int informationClass, out IntPtr buffer, out int bytes);
    [DllImport("wtsapi32.dll")] private static extern void WTSFreeMemory(IntPtr buffer);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] private static extern int SetCurrentProcessExplicitAppUserModelID(string appId);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] private struct SessionInformationLevel1 {
        public uint SessionId;
        public int SessionState;
        public int SessionFlags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 33)] public string WinStationName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 21)] public string UserName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 18)] public string DomainName;
        public long LogonTime;
        public long ConnectTime;
        public long DisconnectTime;
        public long LastInputTime;
        public long CurrentTime;
        public uint IncomingBytes;
        public uint OutgoingBytes;
        public uint IncomingFrames;
        public uint OutgoingFrames;
        public uint IncomingCompressedBytes;
        public uint OutgoingCompressedBytes;
    }
    [StructLayout(LayoutKind.Sequential)] private struct SessionInformation {
        public uint Level;
        public SessionInformationLevel1 Data;
    }
    private static readonly Guid sessionDisplayStatus = new Guid("2B84C20E-AD23-4DDF-93DB-05FFBD7EFCA5");
    private static readonly object outputLock = new object();
    private readonly JavaScriptSerializer serializer = new JavaScriptSerializer();
    private readonly Dictionary<int, string> shortcuts = new Dictionary<int, string>();
    private readonly MediaPlayer mediaPlayer;
    private readonly SystemMediaTransportControls controls;
    private string lastTitle = null;
    private bool disposing = false;
    private bool mediaEnabled = true;
    private bool? sessionLocked = null;
    private bool? displayOff = null;
    private bool sessionNotificationsRegistered = false;
    private IntPtr displayNotification = IntPtr.Zero;

    private static void Emit(object message) {
        lock (outputLock) { Console.WriteLine(new JavaScriptSerializer().Serialize(message)); Console.Out.Flush(); }
    }

    public ShravanamSystemControls() {
        SetCurrentProcessExplicitAppUserModelID("org.karatala.shravanam");
        this.Text = "Shravanam";
        this.ShowInTaskbar = false;
        this.FormBorderStyle = FormBorderStyle.FixedToolWindow;
        this.Opacity = 0;
        IntPtr windowHandle = this.Handle;
        this.mediaPlayer = new MediaPlayer();
        this.mediaPlayer.CommandManager.IsEnabled = false;
        this.controls = this.mediaPlayer.SystemMediaTransportControls;
        this.controls.IsEnabled = false;
        this.controls.IsPlayEnabled = true;
        this.controls.IsPauseEnabled = true;
        this.controls.IsStopEnabled = true;
        this.controls.IsNextEnabled = true;
        this.controls.IsPreviousEnabled = true;
        this.controls.IsFastForwardEnabled = true;
        this.controls.IsRewindEnabled = true;
        this.controls.ButtonPressed += (sender, args) => Emit(new { type = "action", action = args.Button.ToString().ToLowerInvariant() });
        this.controls.PlaybackPositionChangeRequested += (sender, args) => Emit(new { type = "action", action = "seek", position = args.RequestedPlaybackPosition.TotalSeconds });
        this.controls.PlaybackRateChangeRequested += (sender, args) => Emit(new { type = "action", action = "speed", value = args.RequestedPlaybackRate });
        this.sessionNotificationsRegistered = WTSRegisterSessionNotification(windowHandle, 0);
        Guid displaySetting = sessionDisplayStatus;
        this.displayNotification = RegisterPowerSettingNotification(windowHandle, ref displaySetting, 0);
        this.sessionLocked = ReadSessionLocked();
        this.PublishDevice(false);
        this.FormClosed += (sender, args) => this.Release();
        var inputThread = new Thread(this.ReadInput);
        inputThread.IsBackground = true;
        inputThread.Start();
        Emit(new { type = "ready" });
    }

    protected override void SetVisibleCore(bool value) { base.SetVisibleCore(false); }

    private static bool? ReadSessionLocked() {
        IntPtr buffer = IntPtr.Zero;
        try {
            int bytes;
            if (!WTSQuerySessionInformation(IntPtr.Zero, -1, 25, out buffer, out bytes) || buffer == IntPtr.Zero || bytes < Marshal.SizeOf(typeof(SessionInformation))) return null;
            var information = (SessionInformation)Marshal.PtrToStructure(buffer, typeof(SessionInformation));
            if (information.Level != 1) return null;
            if (information.Data.SessionFlags == 0) return true;
            if (information.Data.SessionFlags == 1) return false;
            return null;
        } catch (Exception) { return null; }
        finally { if (buffer != IntPtr.Zero) WTSFreeMemory(buffer); }
    }

    private void PublishDevice(bool activity) {
        Emit(new { type = "device", sessionLocked = this.sessionLocked, displayOff = this.displayOff, activity = activity });
    }

    private void RefreshSessionLocked() {
        bool? current = ReadSessionLocked();
        if (current == this.sessionLocked) return;
        this.sessionLocked = current;
        this.PublishDevice(true);
    }

    private void ReadInput() {
        try {
            string line;
            while ((line = Console.ReadLine()) != null) {
                if (line.Length > 65536) continue;
                string received = line;
                this.BeginInvoke(new Action(() => this.HandleLine(received)));
            }
        } catch (Exception) { }
        try { this.BeginInvoke(new Action(this.Close)); } catch (Exception) { }
    }

    private static double Number(Dictionary<string, object> input, string name, double fallback) {
        object value;
        if (!input.TryGetValue(name, out value)) return fallback;
        double number;
        if (!double.TryParse(Convert.ToString(value, System.Globalization.CultureInfo.InvariantCulture), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out number) || double.IsInfinity(number) || double.IsNaN(number)) return fallback;
        return number;
    }

    private void HandleLine(string line) {
        if (this.disposing) return;
        try {
            var input = this.serializer.Deserialize<Dictionary<string, object>>(line);
            string type = Convert.ToString(input["type"]);
            if (type == "quit") { this.Close(); return; }
            if (type == "configure") { this.Configure(input); return; }
            if (type != "state") return;
            this.RefreshSessionLocked();
            bool available = this.mediaEnabled && input.ContainsKey("available") && Convert.ToBoolean(input["available"]);
            this.controls.IsEnabled = available;
            if (!available) {
                this.controls.PlaybackStatus = MediaPlaybackStatus.Closed;
                this.lastTitle = null;
                return;
            }
            string title = input.ContainsKey("title") ? Convert.ToString(input["title"]) : "Shravanam";
            if (title.Length > 300) title = title.Substring(0, 300);
            if (title != this.lastTitle) {
                this.controls.DisplayUpdater.Type = MediaPlaybackType.Music;
                this.controls.DisplayUpdater.MusicProperties.Title = title;
                this.controls.DisplayUpdater.MusicProperties.Artist = "Shravanam";
                this.controls.DisplayUpdater.Update();
                this.lastTitle = title;
            }
            bool paused = input.ContainsKey("paused") && Convert.ToBoolean(input["paused"]);
            this.controls.PlaybackStatus = paused ? MediaPlaybackStatus.Paused : MediaPlaybackStatus.Playing;
            this.controls.PlaybackRate = Math.Min(3.6, Math.Max(0.2, Number(input, "speed", 1)));
            double duration = Math.Max(0, Number(input, "duration", 0));
            double position = Math.Max(0, Number(input, "position", 0));
            if (duration > 0) position = Math.Min(position, duration);
            var timeline = new SystemMediaTransportControlsTimelineProperties();
            timeline.StartTime = TimeSpan.Zero;
            timeline.MinSeekTime = TimeSpan.Zero;
            timeline.EndTime = TimeSpan.FromSeconds(Math.Max(duration, position));
            timeline.MaxSeekTime = timeline.EndTime;
            timeline.Position = TimeSpan.FromSeconds(position);
            this.controls.UpdateTimelineProperties(timeline);
        } catch (Exception error) { Emit(new { type = "error", error = error.GetType().Name }); }
    }

    private void Configure(Dictionary<string, object> input) {
        this.mediaEnabled = !input.ContainsKey("mediaEnabled") || Convert.ToBoolean(input["mediaEnabled"]);
        if (!this.mediaEnabled) { this.controls.IsEnabled = false; this.controls.PlaybackStatus = MediaPlaybackStatus.Closed; this.lastTitle = null; }
        foreach (int id in this.shortcuts.Keys) UnregisterHotKey(this.Handle, id);
        this.shortcuts.Clear();
        var registered = new List<object>();
        var entries = input.ContainsKey("shortcuts") ? input["shortcuts"] as ArrayList : null;
        if (entries != null) for (int idx = 0; idx < Math.Min(16, entries.Count); idx++) {
            var entry = entries[idx] as Dictionary<string, object>;
            if (entry == null) continue;
            string action = Convert.ToString(entry["action"]);
            if (action != "toggle" && action != "back" && action != "forward" && action != "open") continue;
            int id = 2000 + idx;
            uint modifiers = Convert.ToUInt32(entry["modifiers"]);
            uint key = Convert.ToUInt32(entry["virtualKey"]);
            bool success = key > 0 && key <= 255 && RegisterHotKey(this.Handle, id, modifiers | 0x4000, key);
            if (success) this.shortcuts.Add(id, action);
            registered.Add(new { action = action, key = Convert.ToString(entry["key"]), registered = success });
        }
        Emit(new { type = "configured", shortcuts = registered });
    }

    protected override void WndProc(ref Message message) {
        if (!this.disposing && message.Msg == 0x02B1) {
            int change = message.WParam.ToInt32();
            if (change == 7 || change == 8) {
                this.sessionLocked = change == 7;
                this.PublishDevice(true);
            } else this.RefreshSessionLocked();
        }
        if (!this.disposing && message.Msg == 0x0218 && message.WParam.ToInt32() == 0x8013 && message.LParam != IntPtr.Zero) {
            Guid setting = (Guid)Marshal.PtrToStructure(message.LParam, typeof(Guid));
            if (setting == sessionDisplayStatus) {
                // POWERBROADCAST_SETTING is a GUID, a DWORD length, then its DWORD value.
                int length = Marshal.ReadInt32(message.LParam, 16);
                int displayState = length >= 4 ? Marshal.ReadInt32(message.LParam, 20) : -1;
                bool? current = displayState == 0 ? true : displayState == 1 || displayState == 2 ? (bool?)false : null;
                if (current != this.displayOff) {
                    this.displayOff = current;
                    this.PublishDevice(true);
                }
                message.Result = new IntPtr(1);
                return;
            }
        }
        if (message.Msg == 0x0312) {
            string action;
            if (this.shortcuts.TryGetValue(message.WParam.ToInt32(), out action)) Emit(new { type = "action", origin = "shortcut", action = action });
            return;
        }
        base.WndProc(ref message);
    }

    private void Release() {
        if (this.disposing) return;
        this.disposing = true;
        if (this.sessionNotificationsRegistered) WTSUnRegisterSessionNotification(this.Handle);
        if (this.displayNotification != IntPtr.Zero) UnregisterPowerSettingNotification(this.displayNotification);
        foreach (int id in this.shortcuts.Keys) UnregisterHotKey(this.Handle, id);
        this.shortcuts.Clear();
        this.controls.IsEnabled = false;
        this.mediaPlayer.Dispose();
    }

    [STAThread] public static void Run() {
        Application.EnableVisualStyles();
        Application.Run(new ShravanamSystemControls());
    }
}
'@
$framework = [System.Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory()
$references = @(
    "$env:windir\System32\WinMetadata\Windows.Media.winmd",
    "$env:windir\System32\WinMetadata\Windows.Foundation.winmd",
    (Join-Path $framework 'System.Runtime.WindowsRuntime.dll'),
    [System.Reflection.Assembly]::Load('System.Runtime, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a').Location,
    [System.Reflection.Assembly]::Load('System.Runtime.InteropServices.WindowsRuntime, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a').Location,
    [System.Windows.Forms.Form].Assembly.Location,
    [System.Web.Script.Serialization.JavaScriptSerializer].Assembly.Location,
    [System.Uri].Assembly.Location
)
$compiler = [System.CodeDom.Compiler.CompilerParameters]::new()
foreach ($reference in $references) { $null = $compiler.ReferencedAssemblies.Add($reference) }
Add-Type -TypeDefinition $source -CompilerParameters $compiler
[ShravanamSystemControls]::Run()
