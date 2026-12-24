package tr.borsam.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "McpBridge")
public class McpBridgePlugin extends Plugin {
    private static McpBridgePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    public void handleOnDestroy() {
        // Activity/Plugin yok edildiğinde statik referansı temizle (bağlam sızıntısı + bayat listener).
        if (instance == this) instance = null;
        super.handleOnDestroy();
    }

    static void emitStoppedFromNotification() {
        if (instance != null) {
            instance.notifyListeners("stopped", new JSObject());
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        String status = call.getString("status", "Bağlanıyor…");
        Context ctx = getContext();

        // Android 13+ bildirim izni (yoksa sessizce iste, servis yine de çalışır)
        if (Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED &&
                getActivity() != null) {
            ActivityCompat.requestPermissions(getActivity(),
                    new String[]{Manifest.permission.POST_NOTIFICATIONS}, 707);
        }

        Intent intent = new Intent(ctx, McpBridgeService.class);
        intent.setAction(McpBridgeService.ACTION_START);
        intent.putExtra(McpBridgeService.EXTRA_STATUS, status);
        try {
            ContextCompat.startForegroundService(ctx, intent);
            JSObject out = new JSObject();
            out.put("ok", true);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("Foreground servis başlatılamadı: " + e.getMessage());
        }
    }

    @PluginMethod
    public void updateStatus(PluginCall call) {
        String status = call.getString("status", "MCP Bağlı");
        Context ctx = getContext();
        Intent intent = new Intent(ctx, McpBridgeService.class);
        intent.setAction(McpBridgeService.ACTION_UPDATE);
        intent.putExtra(McpBridgeService.EXTRA_STATUS, status);
        try {
            ContextCompat.startForegroundService(ctx, intent);
        } catch (Exception e) {
            // Servis zaten çalışıyorsa arka plandan startForegroundService kısıtlanabilir; normal startService dener.
            try { ctx.startService(intent); } catch (Exception ignored) {}
        }
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(ctx, McpBridgeService.class);
        ctx.stopService(intent);
        JSObject out = new JSObject();
        out.put("ok", true);
        call.resolve(out);
    }
}
