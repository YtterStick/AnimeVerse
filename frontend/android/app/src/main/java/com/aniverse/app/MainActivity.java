package com.aniverse.app;

import android.content.pm.ActivityInfo;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private volatile boolean isPlayerLocked = false;
    private volatile boolean isFullscreenActive = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Always start in normal portrait mode; only fullscreen video enters landscape.
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);

        WebView webView = getBridge().getWebView();
        if (webView != null) {
            webView.addJavascriptInterface(new AniVerseNativeBridge(), "AniVerseNative");
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = getBridge().getWebView();
                if (isPlayerLocked) {
                    return;
                }

                if (isFullscreenActive) {
                    exitFullscreenInternal();
                    if (wv != null) {
                        wv.post(() -> wv.evaluateJavascript(
                            "window.dispatchEvent(new Event('aniverse:exit-fullscreen'));", null
                        ));
                    }
                    return;
                }

                if (wv != null && wv.canGoBack()) {
                    wv.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) return;

        if (isFullscreenActive) {
            applyImmersiveSystemBars();
        } else {
            // Guarantee portrait + normal system bars when returning from device Home/background
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            restoreNormalSystemBars();
        }
    }

    private void applyImmersiveSystemBars() {
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    private void restoreNormalSystemBars() {
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.show(WindowInsetsCompat.Type.systemBars());
        }
    }

    private void enterFullscreenInternal() {
        isFullscreenActive = true;
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        applyImmersiveSystemBars();
    }

    private void exitFullscreenInternal() {
        isFullscreenActive = false;
        isPlayerLocked = false;
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        restoreNormalSystemBars();
    }

    public class AniVerseNativeBridge {
        @JavascriptInterface
        public void enterFullscreenLandscape() {
            runOnUiThread(MainActivity.this::enterFullscreenInternal);
        }

        @JavascriptInterface
        public void exitFullscreenPortrait() {
            runOnUiThread(MainActivity.this::exitFullscreenInternal);
        }

        @JavascriptInterface
        public void setPlayerLocked(boolean locked) {
            isPlayerLocked = locked;
            if (locked) {
                runOnUiThread(MainActivity.this::applyImmersiveSystemBars);
            }
        }
    }
}
