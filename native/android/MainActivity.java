package org.karatala.shravanam;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import org.karatala.shravanam.player.DevelopmentServer;
import org.karatala.shravanam.player.SharedYouTubeIntent;
import org.karatala.shravanam.player.ShravanamPlayerPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SharedYouTubeIntent.restore(this, savedInstanceState);
        this.registerPlugin(org.karatala.shravanam.player.ShravanamProfilePlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.NativeSettingsPlugin.class);
        this.registerPlugin(ShravanamPlayerPlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.LibraryPlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.FolderPlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.BackgroundPlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.MediaToolsPlugin.class);
        this.registerPlugin(org.karatala.shravanam.player.SourceFeedsPlugin.class);
        this.config = DevelopmentServer.configuration(this);
        super.onCreate(savedInstanceState);
    }

    @Override
    public void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        SharedYouTubeIntent.save(this, state);
    }

    @Override public void onUserInteraction() {
        super.onUserInteraction();
        ShravanamPlayerPlugin.interfaceActivity();
    }

    @Override public void onResume() { org.karatala.shravanam.player.BackgroundPlugin.interfaceVisible(this, true); super.onResume(); }
    @Override public void onPause() { org.karatala.shravanam.player.BackgroundPlugin.interfaceVisible(this, false); super.onPause(); }
}
