package app.glow.mobile;

import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Push от Firebase. Обычные (сообщения, подарки) идут дальше в приложение как раньше,
 * а «тихий» locate — просьба сервера прислать свежую точку: друг открыл карту, а наша точка старая.
 */
public class PushService extends MessagingService {
    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        if ("locate".equals(message.getData().get("type")) && message.getNotification() == null) {
            int lease = 0;
            try {
                String raw = message.getData().get("watchLeaseSec");
                if (raw != null) lease = Math.max(0, Integer.parseInt(raw));
            } catch (NumberFormatException ignored) {
                // старый формат push без аренды — одна точка
            }
            LocationService.locate(getApplicationContext(), lease);
            return;
        }
        super.onMessageReceived(message);
    }
}
