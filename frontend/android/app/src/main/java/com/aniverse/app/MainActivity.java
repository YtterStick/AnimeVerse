package com.aniverse.app;

import android.app.PictureInPictureParams;
import android.app.UiModeManager;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.util.Rational;
import android.view.KeyEvent;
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
    private volatile boolean isVideoPlaying = false;
    private boolean wasInPip = false;

    private boolean isTvDevice() {
        if (BuildConfig.IS_TV) return true;
        PackageManager pm = getPackageManager();
        if (pm != null && pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)) {
            return true;
        }
        UiModeManager uiModeManager = (UiModeManager) getSystemService(UI_MODE_SERVICE);
        return uiModeManager != null
            && uiModeManager.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        final boolean tvMode = isTvDevice();
        if (tvMode) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
            applyImmersiveSystemBars();
        } else {
            // Mobile always starts in normal portrait mode; only fullscreen video enters landscape.
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        }

        WebView webView = getBridge().getWebView();
        if (webView != null) {
            webView.addJavascriptInterface(new AniVerseNativeBridge(), "AniVerseNative");
            if (tvMode) {
                webView.setFocusable(true);
                webView.setFocusableInTouchMode(true);
                webView.requestFocus();
            }
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = getBridge().getWebView();
                if (isPlayerLocked) {
                    return;
                }

                if (tvMode) {
                    if (wv != null) {
                        wv.evaluateJavascript(
                            "(function(){var ev=new CustomEvent('aniverse:tv-back',{detail:{handled:false}});window.dispatchEvent(ev);return ev.detail.handled?'1':'0';})()",
                            result -> {
                                if ("\"1\"".equals(result) || "1".equals(result)) {
                                    return;
                                }
                                if (wv.canGoBack()) {
                                    String url = wv.getUrl();
                                    if (url != null && url.matches(".*/tv/?$")) {
                                        finish();
                                    } else {
                                        wv.goBack();
                                    }
                                } else {
                                    finish();
                                }
                            }
                        );
                        return;
                    }
                    finish();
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
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (isTvDevice() && event.getAction() == KeyEvent.ACTION_DOWN) {
            String mediaKey = null;
            switch (event.getKeyCode()) {
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                    mediaKey = "play_pause";
                    break;
                case KeyEvent.KEYCODE_MEDIA_PLAY:
                    mediaKey = "play";
                    break;
                case KeyEvent.KEYCODE_MEDIA_PAUSE:
                    mediaKey = "pause";
                    break;
                case KeyEvent.KEYCODE_MEDIA_REWIND:
                    mediaKey = "rewind";
                    break;
                case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                    mediaKey = "fast_forward";
                    break;
                case KeyEvent.KEYCODE_MEDIA_NEXT:
                    mediaKey = "next";
                    break;
                case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                    mediaKey = "previous";
                    break;
                default:
                    break;
            }
            if (mediaKey != null) {
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv != null) {
                    final String key = mediaKey;
                    wv.post(() -> wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('aniverse:tv-media-key', { detail: { key: '" + key + "' } }));",
                        null
                    ));
                    return true;
                }
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private PictureInPictureParams buildPipParams() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return null;
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
            .setAspectRatio(new Rational(16, 9));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(isVideoPlaying);
            builder.setSeamlessResizeEnabled(true);
        }
        return builder.build();
    }

    private void updatePipParams() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                PictureInPictureParams params = buildPipParams();
                if (params != null) {
                    setPictureInPictureParams(params);
                }
            } catch (Exception ignored) {
                // Ignore if PiP is not supported on this device/mode
            }
        }
    }

    private void enterPipInternal() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !isInPictureInPictureMode()) {
            try {
                PictureInPictureParams params = buildPipParams();
                if (params != null) {
                    enterPictureInPictureMode(params);
                }
            } catch (Exception ignored) {
                // Ignore if PiP is disabled by user settings
            }
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // On Android 8-11 (and as fallback on 12+), auto-enter mini-player when pressing Home while watching
        if (!isTvDevice() && isVideoPlaying && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !isInPictureInPictureMode()) {
            enterPipInternal();
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        // Keep WebView video rendering & audio alive while in Picture-in-Picture mini-player
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode()) {
            WebView wv = getBridge().getWebView();
            if (wv != null) {
                wv.onResume();
                wv.resumeTimers();
            }
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        // If the user dismissed/swiped away the PiP mini-player, pause playback cleanly
        if (wasInPip) {
            wasInPip = false;
            isVideoPlaying = false;
            updatePipParams();
            WebView wv = getBridge().getWebView();
            if (wv != null) {
                wv.post(() -> wv.evaluateJavascript(
                    "window.dispatchEvent(new Event('aniverse:pip-dismissed'));", null
                ));
            }
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        wasInPip = isInPictureInPictureMode;

        WebView wv = getBridge().getWebView();
        if (wv != null) {
            final String script = "window.dispatchEvent(new CustomEvent('aniverse:pip-change', { detail: { active: "
                + (isInPictureInPictureMode ? "true" : "false") + " } }));";
            wv.post(() -> wv.evaluateJavascript(script, null));
        }

        if (!isInPictureInPictureMode && !isFullscreenActive) {
            if (isTvDevice()) {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
                applyImmersiveSystemBars();
            } else {
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                restoreNormalSystemBars();
            }
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode()) {
            return;
        }

        if (isTvDevice()) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
            applyImmersiveSystemBars();
        } else if (isFullscreenActive) {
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
        if (isTvDevice()) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
            applyImmersiveSystemBars();
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
            restoreNormalSystemBars();
        }
    }

    public class AniVerseNativeBridge {
        @JavascriptInterface
        public boolean isAndroidTv() {
            return isTvDevice();
        }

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

        @JavascriptInterface
        public void setVideoPlaying(boolean playing) {
            isVideoPlaying = playing;
            runOnUiThread(MainActivity.this::updatePipParams);
        }

        @JavascriptInterface
        public void enterPictureInPicture() {
            runOnUiThread(MainActivity.this::enterPipInternal);
        }
    }
}
