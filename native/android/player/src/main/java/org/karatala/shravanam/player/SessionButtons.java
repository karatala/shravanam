package org.karatala.shravanam.player;

import android.os.Bundle;
import androidx.annotation.OptIn;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.session.CommandButton;
import androidx.media3.session.SessionCommand;
import com.getcapacitor.JSObject;
import com.google.common.collect.ImmutableList;
import java.util.List;
import org.json.JSONObject;

/** The buttons of the media notification and their session commands. PlaybackService creates it. Its state belongs to the main thread unless a method says otherwise. */
@OptIn(markerClass = UnstableApi.class)
final class SessionButtons {
    private final PlaybackService service;
    /** Notification buttons with their own session command; the headset keys keep their Previous/Next rewind. */
    static final List<String> SESSION_ACTIONS = ImmutableList.of("bookmark", "previous", "next", "repeat", "shuffle", "ab-loop", "stop");

    SessionButtons(PlaybackService service) { this.service = service; }

    static SessionCommand sessionCommand(String action) { return new SessionCommand("shravanam." + action, Bundle.EMPTY); }
    JSONObject notificationButtons;

    void updateButtons() {
        this.service.controls.refresh();
        if (this.service.session == null) return;
        JSONObject chosen = this.notificationButtons();
        ImmutableList.Builder<CommandButton> buttons = ImmutableList.builder();
        this.addButton(buttons, chosen.optString("back"), CommandButton.SLOT_BACK);
        this.addButton(buttons, chosen.optString("forward"), CommandButton.SLOT_FORWARD);
        this.addButton(buttons, chosen.optString("backSecondary"), CommandButton.SLOT_BACK_SECONDARY, CommandButton.SLOT_OVERFLOW);
        this.addButton(buttons, chosen.optString("forwardSecondary"), CommandButton.SLOT_FORWARD_SECONDARY, CommandButton.SLOT_OVERFLOW);
        this.service.session.setMediaButtonPreferences(buttons.build());
    }

    private void addButton(ImmutableList.Builder<CommandButton> buttons, String action, int... slots) {
        CommandButton.Builder button;
        String name;
        switch (action) {
            case "seek-back": button = new CommandButton.Builder(this.seekIcon(true, this.service.backward)); name = this.service.getString(R.string.shravanam_seek_back, this.service.backward); break;
            case "seek-forward": button = new CommandButton.Builder(this.seekIcon(false, this.service.forward)); name = this.service.getString(R.string.shravanam_seek_forward, this.service.forward); break;
            case "previous": button = new CommandButton.Builder(CommandButton.ICON_PREVIOUS); name = this.service.getString(R.string.shravanam_previous); break;
            case "next": button = new CommandButton.Builder(CommandButton.ICON_NEXT); name = this.service.getString(R.string.shravanam_next); break;
            case "bookmark": button = new CommandButton.Builder(CommandButton.ICON_UNDEFINED).setCustomIconResId(R.drawable.shravanam_action_bookmark); name = this.service.getString(R.string.shravanam_bookmark); break;
            case "repeat":
                button = new CommandButton.Builder("one".equals(this.service.queue.repeat) ? CommandButton.ICON_REPEAT_ONE : "queue".equals(this.service.queue.repeat) ? CommandButton.ICON_REPEAT_ALL : CommandButton.ICON_REPEAT_OFF);
                name = this.service.getString("one".equals(this.service.queue.repeat) ? R.string.shravanam_repeat_one : "queue".equals(this.service.queue.repeat) ? R.string.shravanam_repeat_queue : R.string.shravanam_repeat_off);
                break;
            case "shuffle":
                button = new CommandButton.Builder(this.service.queue.shuffle ? CommandButton.ICON_SHUFFLE_ON : CommandButton.ICON_SHUFFLE_OFF);
                name = this.service.getString(this.service.queue.shuffle ? R.string.shravanam_shuffle_on : R.string.shravanam_shuffle_off);
                break;
            case "ab-loop":
                button = new CommandButton.Builder(CommandButton.ICON_UNDEFINED).setCustomIconResId(this.service.loops.abStart == null ? R.drawable.shravanam_action_ab : this.service.loops.abEnd == null ? R.drawable.shravanam_action_ab_start : R.drawable.shravanam_action_ab_on);
                name = this.service.getString(this.service.loops.abStart == null ? R.string.shravanam_ab_start : this.service.loops.abEnd == null ? R.string.shravanam_ab_end : R.string.shravanam_ab_off);
                break;
            case "stop": button = new CommandButton.Builder(CommandButton.ICON_STOP); name = this.service.getString(R.string.shravanam_resume_stop); break;
            default: return;
        }
        if (action.equals("seek-back")) button.setPlayerCommand(Player.COMMAND_SEEK_BACK);
        else if (action.equals("seek-forward")) button.setPlayerCommand(Player.COMMAND_SEEK_FORWARD);
        else button.setSessionCommand(SessionButtons.sessionCommand(action));
        buttons.add(button.setSlots(slots).setDisplayName(name).build());
    }

    JSONObject notificationButtons() {
        if (this.notificationButtons != null) return this.notificationButtons;
        Object saved = JSONObject.NULL;
        try { saved = this.service.mode(new JSObject().put("type", "buttons").put("value", new JSONObject(this.service.settings.getString("notification-buttons", "{}")))); }
        catch (org.json.JSONException failure) { PlaybackDiagnostics.record("notification.buttons.failed", "Using the default notification buttons", failure); }
        this.notificationButtons = saved instanceof JSONObject ? (JSONObject) saved : (JSONObject) this.service.mode(new JSObject().put("type", "default-buttons"));
        return this.notificationButtons;
    }

    void save(Object requested) {
        Object value = this.service.mode(new JSObject().put("type", "buttons").put("value", requested));
        if (!(value instanceof JSONObject)) throw new IllegalArgumentException("Invalid notification buttons");
        this.notificationButtons = (JSONObject) value;
        this.service.settings.edit().putString("notification-buttons", value.toString()).apply();
        this.updateButtons();
    }

    void sessionAction(String action) {
        if (action.equals("stop")) { this.service.controls.stop(); return; }
        this.service.userActivity(action.equals("bookmark") ? "bookmark" : "button");
        switch (action) {
            case "previous": this.service.queue.skipRecording(-1); break;
            case "next": this.service.queue.skipRecording(1); break;
            case "repeat": this.service.queue.setRepeat((String) this.service.mode(new JSObject().put("type", "next-repeat").put("value", this.service.queue.repeat))); break;
            case "shuffle": this.service.queue.setShuffle(!this.service.queue.shuffle); break;
            case "ab-loop": this.service.loops.toggleAbLoop(); break;
        }
    }

    private int seekIcon(boolean back, int seconds) {
        switch (seconds) {
            case 5: return back ? CommandButton.ICON_SKIP_BACK_5 : CommandButton.ICON_SKIP_FORWARD_5;
            case 10: return back ? CommandButton.ICON_SKIP_BACK_10 : CommandButton.ICON_SKIP_FORWARD_10;
            case 15: return back ? CommandButton.ICON_SKIP_BACK_15 : CommandButton.ICON_SKIP_FORWARD_15;
            case 30: return back ? CommandButton.ICON_SKIP_BACK_30 : CommandButton.ICON_SKIP_FORWARD_30;
            default: return back ? CommandButton.ICON_SKIP_BACK : CommandButton.ICON_SKIP_FORWARD;
        }
    }
}
