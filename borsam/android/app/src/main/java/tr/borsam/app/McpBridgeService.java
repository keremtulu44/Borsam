package tr.borsam.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;

/**
 * Son kullanılanlarda / split screen'de Borsam MCP WebSocket köprüsünü
 * canlı tutan Foreground Service. Bildirimdeki "Durdur" tuşu köprüyü kapatır.
 */
public class McpBridgeService extends Service {
    public static final String CHANNEL_ID = "borsam_mcp_ch";
    public static final int NOTIF_ID = 7070;
    public static final String ACTION_START = "tr.borsam.app.MCP_START";
    public static final String ACTION_STOP = "tr.borsam.app.MCP_STOP";
    public static final String ACTION_UPDATE = "tr.borsam.app.MCP_UPDATE";
    public static final String EXTRA_STATUS = "status";

    private PowerManager.WakeLock wakeLock;
    private boolean isForeground = false;

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            McpBridgePlugin.emitStoppedFromNotification();
            releaseWakeLock();
            isForeground = false;
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        String status = intent != null ? intent.getStringExtra(EXTRA_STATUS) : null;
        if (status == null || status.isEmpty()) status = "MCP Köprüsü hazırlanıyor…";

        if (!isForeground) {
            Notification n = buildNotification(status);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NOTIF_ID, n);
            }
            isForeground = true;
            // WakeLock yalnızca ilk başlatmada alınır; durum güncellemeleri 6 saatlik güvenlik sınırını uzatmaz.
            acquireWakeLock();
        } else {
            // ACTION_UPDATE: her başlangıçta yeniden startForeground() yerine bildirimi güncelle.
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.notify(NOTIF_ID, buildNotification(status));
        }
        // JS köprüsü yeniden bağlanmayı kendi yönetir; sistem servisi otomatik diriltmesin.
        return START_NOT_STICKY;
    }

    private Notification buildNotification(String statusText) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
                this, 0, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        Intent stopIntent = new Intent(this, McpBridgeService.class);
        stopIntent.setAction(ACTION_STOP);
        // Android 8+ arka plandan FGS başlatma kısıtı nedeniyle getForegroundService kullanılır.
        PendingIntent stopPi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? PendingIntent.getForegroundService(
                        this, 1, stopIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.getService(
                        this, 1, stopIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
                .setContentTitle("Borsam MCP Köprüsü")
                .setContentText(statusText)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openPi)
                .addAction(0, "Durdur", stopPi)
                .build();
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                        CHANNEL_ID, "Borsam MCP Köprüsü", NotificationManager.IMPORTANCE_LOW);
                ch.setDescription("AI ajanları için arka plan MCP bağlantısı");
                nm.createNotificationChannel(ch);
            }
        }
    }

    private void acquireWakeLock() {
        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Borsam::McpWakeLock");
                wakeLock.setReferenceCounted(false);
            }
        }
        if (wakeLock != null && !wakeLock.isHeld()) {
            wakeLock.acquire(6 * 60 * 60 * 1000L); // en fazla 6 saat güvenlik sınırı
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) {
            try { wakeLock.release(); } catch (Exception ignored) {}
        }
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        isForeground = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
