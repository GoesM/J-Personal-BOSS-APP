package cn.goesm.jboss;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.*;

/** The application UI is entirely local. Network operations are brokered by Bridge. */
public final class MainActivity extends Activity {
    private static final String ENTRY = "https://appassets.androidplatform.net/src/index.html";
    private static final int PICK_FILE = 5010;
    private WebView web;
    private Bridge bridge;
    private ValueCallback<Uri[]> chooser;
    private boolean choosingMany;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xfff7f6fd);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets area = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime());
                view.setPadding(area.left, area.top, area.right, area.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(true); // No onCreateWindow handler. Popups are denied.
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new Chrome());
        bridge = new Bridge(this, web);
        web.addJavascriptInterface(bridge, "BossNative");
        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        web.loadUrl(ENTRY);
    }

    private static WebResourceResponse denied() {
        return new WebResourceResponse("text/plain", "utf-8", 403, "Forbidden",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private final class LocalClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
            return true; // Native actions handle all outbound links. Never navigate the privileged WebView.
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!"GET".equals(request.getMethod()) || !"https".equals(uri.getScheme()) ||
                    !"appassets.androidplatform.net".equals(uri.getEncodedAuthority()) ||
                    (request.isForMainFrame() && !ENTRY.equals(uri.toString()))) return denied();
            String path = uri.getPath();
            if (path == null || !path.startsWith("/") || path.contains("\\") || path.indexOf(0) >= 0)
                return denied();
            for (String part : path.substring(1).split("/", -1))
                if (part.isEmpty() || part.equals(".") || part.equals("..")) return denied();
            String extension = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
            String mime;
            switch (extension) {
                case "html":
                    if (!request.isForMainFrame()) return denied();
                    mime = "text/html"; break;
                case "js": case "mjs": mime = "text/javascript"; break;
                case "css": mime = "text/css"; break;
                case "svg": mime = "image/svg+xml"; break;
                case "png": mime = "image/png"; break;
                case "json": mime = "application/json"; break;
                case "wasm": mime = "application/wasm"; break;
                case "bcmap": case "ttf": case "pfb": mime = "application/octet-stream"; break;
                default: return denied();
            }
            Map<String,String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            headers.put("X-Content-Type-Options", "nosniff");
            headers.put("Content-Security-Policy",
                    "frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'");
            try {
                return new WebResourceResponse(mime, mime.startsWith("text/") ? "utf-8" : null,
                        200, "OK", headers, getAssets().open(path.substring(1)));
            } catch (IOException ignored) { return denied(); }
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public boolean onJsAlert(WebView v, String url, String text, JsResult result) {
            new AlertDialog.Builder(MainActivity.this).setMessage(text)
                    .setPositiveButton("确定", (d,w) -> result.confirm())
                    .setOnCancelListener(d -> result.cancel()).show();
            return true;
        }
        @Override public boolean onJsConfirm(WebView v, String url, String text, JsResult result) {
            new AlertDialog.Builder(MainActivity.this).setMessage(text)
                    .setPositiveButton("确定", (d,w) -> result.confirm())
                    .setNegativeButton("取消", (d,w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel()).show();
            return true;
        }
        @Override public boolean onJsPrompt(WebView v, String url, String text, String initial, JsPromptResult result) {
            EditText input = new EditText(MainActivity.this);
            input.setText(initial);
            input.selectAll();
            new AlertDialog.Builder(MainActivity.this).setMessage(text).setView(input)
                    .setPositiveButton("确定", (d,w) -> result.confirm(input.getText().toString()))
                    .setNegativeButton("取消", (d,w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel()).show();
            return true;
        }

        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (chooser != null) { callback.onReceiveValue(null); return true; }
            chooser = callback;
            choosingMany = params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
            Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, choosingMany);
            Set<String> types = new LinkedHashSet<>();
            boolean unrestricted = false;
            for (String accept : params.getAcceptTypes()) for (String token : accept.split(",")) {
                String type = token.trim().toLowerCase(Locale.ROOT);
                if (type.startsWith(".")) type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(type.substring(1));
                if (type == null || !type.contains("/") || type.equals("*/*")) unrestricted = true;
                else types.add(type);
            }
            if (!unrestricted && !types.isEmpty()) {
                if (types.size() == 1) pick.setType(types.iterator().next());
                else pick.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
            }
            try { startActivityForResult(pick, PICK_FILE); }
            catch (RuntimeException error) {
                chooser = null;
                callback.onReceiveValue(null);
                Toast.makeText(MainActivity.this, "系统文件选择器不可用", Toast.LENGTH_SHORT).show();
            }
            return true;
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK_FILE) {
            if (bridge != null) bridge.onResult(code, result, data);
            return;
        }
        ValueCallback<Uri[]> callback = chooser;
        chooser = null;
        if (callback == null) return;
        Set<Uri> uris = new LinkedHashSet<>();
        if (result == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount() && (choosingMany || uris.isEmpty()); i++)
                    addSelection(uris, clip.getItemAt(i).getUri());
            } else addSelection(uris, data.getData());
        }
        callback.onReceiveValue(uris.isEmpty() ? null : uris.toArray(new Uri[0]));
    }

    private void addSelection(Set<Uri> uris, Uri uri) {
        if (uri != null && "content".equals(uri.getScheme()) && uri.getAuthority() != null &&
                !uri.getAuthority().startsWith(getPackageName()) &&
                checkCallingOrSelfUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        == PackageManager.PERMISSION_GRANTED) uris.add(uri);
    }

    public String getIcon() {
        return getSharedPreferences("appearance", MODE_PRIVATE).getString("icon", "INFJ");
    }
    public void setIcon(String id) {
        if (id == null || !id.matches("[EI][NS][FT][JP]")) throw new IllegalArgumentException("未知图标");
        PackageManager pm = getPackageManager();
        // Leave at least one launcher enabled even if Android interrupts the switch.
        pm.setComponentEnabledSetting(launcher(id), PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
                PackageManager.DONT_KILL_APP);
        String[] icons = getResources().getStringArray(
                getResources().getIdentifier("icon_ids", "array", getPackageName()));
        for (String other : icons) if (!other.equals(id)) {
            ComponentName component = launcher(other);
            int state = pm.getComponentEnabledSetting(component);
            if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED ||
                    (state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && other.equals("INFJ")))
                pm.setComponentEnabledSetting(component, PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                        PackageManager.DONT_KILL_APP);
        }
        getSharedPreferences("appearance", MODE_PRIVATE).edit().putString("icon", id).apply();
    }
    private ComponentName launcher(String id) {
        return new ComponentName(this, getPackageName() + ".Icon" + id);
    }

    private void handleBack() {
        if (web != null) web.evaluateJavascript("typeof window.mobileBack==='function' && window.mobileBack()",
                handled -> { if (!"true".equals(handled) && !isFinishing()) moveTaskToBack(true); });
    }
    @Override public void onBackPressed() { handleBack(); }
    @Override protected void onDestroy() {
        if (chooser != null) { chooser.onReceiveValue(null); chooser = null; }
        if (bridge != null) bridge.close();
        if (web != null) {
            web.removeJavascriptInterface("BossNative");
            ((ViewGroup)web.getParent()).removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
