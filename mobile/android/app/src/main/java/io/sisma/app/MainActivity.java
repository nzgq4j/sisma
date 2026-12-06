package io.sisma.app;

import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        lockPhonesToPortrait(getResources().getConfiguration());
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // A foldable can change between phone and tablet size while the app is open.
        lockPhonesToPortrait(newConfig);
    }

    /**
     * Phones stay upright: sideways, the title bar, Filters panel and tab bar leave too little room for the feed, map
     * and globe. Tablets (smallest width 600 dp or more) still rotate, as on iPad.
     */
    private void lockPhonesToPortrait(Configuration c) {
        int want = c.smallestScreenWidthDp < 600
            ? ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
            : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
        if (getRequestedOrientation() != want) setRequestedOrientation(want);
    }
}
