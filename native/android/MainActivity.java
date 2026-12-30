package org.karatala.shravanam;

import android.os.Bundle;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import org.karatala.shravanam.player.DevelopmentServer;
import org.karatala.shravanam.player.SharedYouTubeIntent;
import org.karatala.shravanam.player.ShravanamPlayerPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SharedYouTubeIntent.restore(this, savedInstanceState);
        this.registerPlugin(org.karatala.shravanam.player.ShravanamProfilePlugin.class);
        this.registerPlugin(ShravanamPlayerPlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.LibraryPlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.FolderPlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.BackgroundPlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.MediaToolsPlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.SourceFeedsPlugin.class);
        this.config = DevelopmentServer.configuration(this);
        super.onCreate(savedInstanceState);
        // The system Back button first asks the interface (one step back: a popup, a mode or a page); on the Library page Android does its usual Back.
        this.getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() {
                OnBackPressedCallback callback = this;
                if (MainActivity.this.getBridge() == null) { MainActivity.this.systemBack(callback); return; }
                MainActivity.this.getBridge().getWebView().evaluateJavascript("Boolean(window.shravanamBack && window.shravanamBack())", value -> { if (!"true".equals(value)) MainActivity.this.systemBack(callback); });
            }
        });
    }

    private void systemBack(OnBackPressedCallback callback) {
        callback.setEnabled(false);
        this.getOnBackPressedDispatcher().onBackPressed();
        callback.setEnabled(true);
    }

    @Override
    public void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        SharedYouTubeIntent.save(this, state);
    }

    @Override public boolean dispatchKeyEvent(android.view.KeyEvent event) { return ShravanamPlayerPlugin.volumeKey(event) || super.dispatchKeyEvent(event); }

    @Override public void onUserInteraction() {
        super.onUserInteraction();
        ShravanamPlayerPlugin.interfaceActivity();
    }

    @Override public void onResume() { org.karatala.shravanam.player.BackgroundPlugin.interfaceVisible(this, true); super.onResume(); }
    @Override public void onPause() { org.karatala.shravanam.player.BackgroundPlugin.interfaceVisible(this, false); super.onPause(); }
}
