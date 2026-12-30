import AppKit
import Carbon
import CoreAudio
import CoreGraphics
import MediaPlayer

// This helper owns OS registration and observation only. It never opens media or plays audio.
final class SystemControls {
    private let center = MPRemoteCommandCenter.shared()
    private let nowPlaying = MPNowPlayingInfoCenter.default()
    private let outputLock = NSLock()
    private var closed = false
    private var available = false
    private var mediaEnabled = true
    private var shortcuts: [UInt32: String] = [:]
    private var hotKeys: [EventHotKeyRef] = []
    private var eventHandler: EventHandlerRef?
    private var workspaceTokens: [NSObjectProtocol] = []
    private var timer: Timer?
    private var previousDisplay: Bool?
    private var audioDevice: AudioObjectID = 0
    private var outputSource: UInt32 = 0
    private var volumeListeners: [(AudioObjectID, AudioObjectPropertyAddress, AudioObjectPropertyListenerBlock)] = []

    init() {
        self.registerCommands()
        var event = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(), { _, event, pointer in
            guard let event = event, let pointer = pointer else { return OSStatus(eventNotHandledErr) }
            var identifier = EventHotKeyID()
            guard GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil, UInt32(MemoryLayout<EventHotKeyID>.size), nil, &identifier) == noErr else { return OSStatus(eventNotHandledErr) }
            let helper = Unmanaged<SystemControls>.fromOpaque(pointer).takeUnretainedValue()
            helper.hotKey(identifier.id)
            return noErr
        }, 1, &event, Unmanaged.passUnretained(self).toOpaque(), &self.eventHandler)
        let workspace = NSWorkspace.shared.notificationCenter
        for notification in [NSWorkspace.screensDidSleepNotification, NSWorkspace.screensDidWakeNotification, NSWorkspace.didWakeNotification, NSWorkspace.sessionDidBecomeActiveNotification, NSWorkspace.sessionDidResignActiveNotification] {
            self.workspaceTokens.append(workspace.addObserver(forName: notification, object: nil, queue: .main) { [weak self] _ in self?.device(activity: true) })
        }
        self.observeOutput()
        var output = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        self.listen(AudioObjectID(kAudioObjectSystemObject), &output) { [weak self] _, _ in self?.observeOutput(); self?.device(activity: true) }
        self.timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.device(activity: false) }
        self.emit(["type": "ready", "capabilities": self.capabilities()])
        self.device(activity: false)
    }

    private func emit(_ value: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(value), let bytes = try? JSONSerialization.data(withJSONObject: value), bytes.count <= 65536 else { return }
        self.outputLock.lock()
        defer { self.outputLock.unlock() }
        FileHandle.standardOutput.write(bytes)
        FileHandle.standardOutput.write(Data([10]))
    }
    private func action(_ action: String, extra: [String: Any] = [:]) {
        var value = extra
        value["type"] = "action"
        value["action"] = action
        self.emit(value)
    }
    private func register(_ command: MPRemoteCommand, _ action: String) {
        command.addTarget { [weak self] _ in
            guard let helper = self, helper.available, helper.mediaEnabled else { return .noSuchContent }
            helper.action(action)
            return .success
        }
    }
    private func registerCommands() {
        self.register(self.center.playCommand, "play")
        self.register(self.center.pauseCommand, "pause")
        self.register(self.center.stopCommand, "stop")
        self.register(self.center.togglePlayPauseCommand, "toggle")
        self.register(self.center.nextTrackCommand, "next")
        self.register(self.center.previousTrackCommand, "previous")
        self.register(self.center.skipBackwardCommand, "back")
        self.register(self.center.skipForwardCommand, "forward")
        self.center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let helper = self, helper.available, helper.mediaEnabled, let position = event as? MPChangePlaybackPositionCommandEvent else { return .noSuchContent }
            helper.action("seek", extra: ["position": position.positionTime])
            return .success
        }
        self.center.changePlaybackRateCommand.supportedPlaybackRates = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3].map { NSNumber(value: $0) }
        self.center.changePlaybackRateCommand.addTarget { [weak self] event in
            guard let helper = self, helper.available, helper.mediaEnabled, let speed = event as? MPChangePlaybackRateCommandEvent else { return .noSuchContent }
            helper.action("speed", extra: ["value": speed.playbackRate])
            return .success
        }
        self.commands(false)
    }
    private func commands(_ enabled: Bool) {
        for command in [self.center.playCommand, self.center.pauseCommand, self.center.stopCommand, self.center.togglePlayPauseCommand, self.center.nextTrackCommand, self.center.previousTrackCommand, self.center.skipBackwardCommand, self.center.skipForwardCommand, self.center.changePlaybackPositionCommand, self.center.changePlaybackRateCommand] {
            command.isEnabled = enabled
        }
    }
    private func capabilities() -> [String: Any] {
        // Session switching and idle time do not prove a screen lock. There is no supported lock query here.
        return ["media": true, "shortcuts": self.eventHandler == nil ? "none" : "native", "screenLock": false, "displayPower": self.displayOff() != nil, "activity": true]
    }
    private func displayOff() -> Bool? {
        var count: UInt32 = 0
        guard CGGetOnlineDisplayList(0, nil, &count) == .success, count > 0, count <= 64 else { return nil }
        var displays = [CGDirectDisplayID](repeating: 0, count: Int(count))
        let maximum = count
        let result = displays.withUnsafeMutableBufferPointer { CGGetOnlineDisplayList(maximum, $0.baseAddress, &count) }
        guard result == .success, count > 0 else { return nil }
        return displays.prefix(Int(count)).allSatisfy { CGDisplayIsAsleep($0) != 0 }
    }
    private func device(activity: Bool) {
        let display = self.displayOff()
        if activity || display != self.previousDisplay {
            self.previousDisplay = display
            self.emit(["type": "device", "sessionLocked": NSNull(), "displayOff": display.map { $0 as Any } ?? NSNull(), "activity": activity])
            self.emit(["type": "capabilities", "capabilities": self.capabilities()])
        }
    }
    private func listen(_ object: AudioObjectID, _ address: inout AudioObjectPropertyAddress, _ callback: @escaping AudioObjectPropertyListenerBlock) {
        if AudioObjectHasProperty(object, &address), AudioObjectAddPropertyListenerBlock(object, &address, .main, callback) == noErr {
            self.volumeListeners.append((object, address, callback))
        }
    }
    private func alive(_ device: AudioObjectID) -> Bool {
        var address = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyDeviceIsAlive, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var value = UInt32(0)
        var size = UInt32(MemoryLayout<UInt32>.size)
        return AudioObjectGetPropertyData(device, &address, 0, nil, &size, &value) == noErr && value != 0
    }
    // A Mac with one device for the speakers and the socket changes only the source: 'hdpn' is headphones.
    private func readSource() -> UInt32 {
        var address = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyDataSource, mScope: kAudioDevicePropertyScopeOutput, mElement: kAudioObjectPropertyElementMain)
        var value = UInt32(0)
        var size = UInt32(MemoryLayout<UInt32>.size)
        return AudioObjectGetPropertyData(self.audioDevice, &address, 0, nil, &size, &value) == noErr ? value : 0
    }
    private func sourceChanged() {
        let previous = self.outputSource
        self.outputSource = self.readSource()
        if previous == 0x6864706E && self.outputSource != previous { self.emit(["type": "output-removed"]) }
    }
    private func observeOutput() {
        var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
        var device = AudioObjectID(0)
        var size = UInt32(MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &device) == noErr, device != self.audioDevice else { return }
        for (object, original, callback) in self.volumeListeners where object != AudioObjectID(kAudioObjectSystemObject) { var value = original; AudioObjectRemovePropertyListenerBlock(object, &value, .main, callback) }
        self.volumeListeners.removeAll { $0.0 != AudioObjectID(kAudioObjectSystemObject) }
        let previous = self.audioDevice
        self.audioDevice = device
        self.outputSource = self.readSource()
        // The system can choose the next device a moment before it reports the unplugged one as absent.
        if previous != 0 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in if let helper = self, !helper.closed, !helper.alive(previous) { helper.emit(["type": "output-removed"]) } } }
        var source = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyDataSource, mScope: kAudioDevicePropertyScopeOutput, mElement: kAudioObjectPropertyElementMain)
        self.listen(device, &source) { [weak self] _, _ in self?.sourceChanged() }
        for element in [kAudioObjectPropertyElementMain, AudioObjectPropertyElement(1), AudioObjectPropertyElement(2)] {
            for selector in [kAudioDevicePropertyVolumeScalar, kAudioDevicePropertyMute] {
                var value = AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioDevicePropertyScopeOutput, mElement: element)
                self.listen(device, &value) { [weak self] _, _ in self?.device(activity: true) }
            }
        }
    }
    private func hotKey(_ identifier: UInt32) {
        if let action = self.shortcuts[identifier] { self.action(action, extra: ["origin": "shortcut"]) }
    }
    private func keyCode(_ virtual: Int) -> UInt32? {
        let fixed: [Int: UInt32] = [32: UInt32(kVK_Space), 37: UInt32(kVK_LeftArrow), 38: UInt32(kVK_UpArrow), 39: UInt32(kVK_RightArrow), 40: UInt32(kVK_DownArrow), 36: UInt32(kVK_Home), 35: UInt32(kVK_End), 33: UInt32(kVK_PageUp), 34: UInt32(kVK_PageDown)]
        if let value = fixed[virtual] { return value }
        let letters: [Int] = [kVK_ANSI_A, kVK_ANSI_B, kVK_ANSI_C, kVK_ANSI_D, kVK_ANSI_E, kVK_ANSI_F, kVK_ANSI_G, kVK_ANSI_H, kVK_ANSI_I, kVK_ANSI_J, kVK_ANSI_K, kVK_ANSI_L, kVK_ANSI_M, kVK_ANSI_N, kVK_ANSI_O, kVK_ANSI_P, kVK_ANSI_Q, kVK_ANSI_R, kVK_ANSI_S, kVK_ANSI_T, kVK_ANSI_U, kVK_ANSI_V, kVK_ANSI_W, kVK_ANSI_X, kVK_ANSI_Y, kVK_ANSI_Z]
        if virtual >= 65 && virtual <= 90 { return UInt32(letters[virtual - 65]) }
        let digits: [Int] = [kVK_ANSI_0, kVK_ANSI_1, kVK_ANSI_2, kVK_ANSI_3, kVK_ANSI_4, kVK_ANSI_5, kVK_ANSI_6, kVK_ANSI_7, kVK_ANSI_8, kVK_ANSI_9]
        if virtual >= 48 && virtual <= 57 { return UInt32(digits[virtual - 48]) }
        let functions: [Int] = [kVK_F1, kVK_F2, kVK_F3, kVK_F4, kVK_F5, kVK_F6, kVK_F7, kVK_F8, kVK_F9, kVK_F10, kVK_F11, kVK_F12, kVK_F13, kVK_F14, kVK_F15, kVK_F16, kVK_F17, kVK_F18, kVK_F19, kVK_F20]
        return virtual >= 112 && virtual <= 131 ? UInt32(functions[virtual - 112]) : nil
    }
    private func configure(_ requests: [[String: Any]]) {
        for key in self.hotKeys { UnregisterEventHotKey(key) }
        self.hotKeys.removeAll()
        self.shortcuts.removeAll()
        var result: [[String: Any]] = []
        for (index, request) in requests.prefix(16).enumerated() {
            var response = request
            var accepted = false
            if self.eventHandler != nil, let flags = request["modifiers"] as? Int, let virtual = request["virtualKey"] as? Int, let key = self.keyCode(virtual), let action = request["action"] as? String {
                let modifiers = (flags & 2 != 0 ? UInt32(controlKey) : 0) | (flags & 1 != 0 ? UInt32(optionKey) : 0) | (flags & 4 != 0 ? UInt32(shiftKey) : 0) | (flags & 8 != 0 ? UInt32(cmdKey) : 0)
                var reference: EventHotKeyRef?
                let identifier = UInt32(index + 1)
                if RegisterEventHotKey(key, modifiers, EventHotKeyID(signature: OSType(0x53485256), id: identifier), GetApplicationEventTarget(), 0, &reference) == noErr, let reference = reference {
                    self.hotKeys.append(reference)
                    self.shortcuts[identifier] = action
                    accepted = true
                }
            }
            response["registered"] = accepted
            result.append(response)
        }
        self.emit(["type": "configured", "shortcuts": result])
    }
    private func update(_ state: [String: Any]) {
        self.available = state["available"] as? Bool ?? false
        self.commands(self.available && self.mediaEnabled)
        guard self.available && self.mediaEnabled else { self.nowPlaying.nowPlayingInfo = nil; self.nowPlaying.playbackState = .stopped; return }
        let paused = state["paused"] as? Bool ?? true
        let rate = state["speed"] as? Double ?? 1
        self.nowPlaying.nowPlayingInfo = [MPMediaItemPropertyTitle: state["title"] as? String ?? "Shravanam", MPMediaItemPropertyPlaybackDuration: state["duration"] as? Double ?? 0, MPNowPlayingInfoPropertyElapsedPlaybackTime: state["position"] as? Double ?? 0, MPNowPlayingInfoPropertyPlaybackRate: paused ? 0 : rate, MPNowPlayingInfoPropertyDefaultPlaybackRate: rate, MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue]
        self.nowPlaying.playbackState = paused ? .paused : .playing
        self.center.skipBackwardCommand.preferredIntervals = [NSNumber(value: state["backward"] as? Double ?? 15)]
        self.center.skipForwardCommand.preferredIntervals = [NSNumber(value: state["forward"] as? Double ?? 30)]
    }
    func receive(_ message: [String: Any]) {
        switch message["type"] as? String {
        case "quit": self.close()
        case "configure":
            self.mediaEnabled = message["mediaEnabled"] as? Bool ?? true
            if !self.mediaEnabled { self.commands(false); self.nowPlaying.nowPlayingInfo = nil; self.nowPlaying.playbackState = .stopped }
            self.configure(message["shortcuts"] as? [[String: Any]] ?? [])
        case "state": self.update(message)
        default: self.close()
        }
    }
    func close() {
        if self.closed { return }
        self.closed = true
        self.timer?.invalidate()
        self.commands(false)
        self.nowPlaying.nowPlayingInfo = nil
        self.nowPlaying.playbackState = .stopped
        for key in self.hotKeys { UnregisterEventHotKey(key) }
        if let handler = self.eventHandler { RemoveEventHandler(handler) }
        for token in self.workspaceTokens { NSWorkspace.shared.notificationCenter.removeObserver(token) }
        for (object, original, callback) in self.volumeListeners { var address = original; AudioObjectRemovePropertyListenerBlock(object, &address, .main, callback) }
        NSApplication.shared.terminate(nil)
    }
}

let application = NSApplication.shared
application.setActivationPolicy(.accessory)
let helper = SystemControls()
DispatchQueue.global(qos: .utility).async {
    while let line = readLine() {
        guard line.utf8.count <= 65536, let bytes = line.data(using: .utf8), let message = (try? JSONSerialization.jsonObject(with: bytes)) as? [String: Any] else { break }
        DispatchQueue.main.async { helper.receive(message) }
    }
    DispatchQueue.main.async { helper.close() }
}
application.run()
