package fr.ghermin.eprouvette

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * Minuteur du temps d'attente d'un test : une alarme à l'heure juste, puis une notification qui sonne.
 * Un emplacement (slot) par test : plusieurs tests peuvent attendre en même temps.
 */
class TimerReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val text = intent.getStringExtra(EXTRA_TEXT) ?: return
        val slot = intent.getIntExtra(EXTRA_SLOT, 1)
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return
        val open = PendingIntent.getActivity(
            context, 0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(context.getColor(R.color.accent))
            .setContentTitle(context.getString(R.string.timer_title))
            .setContentText(text)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(open)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(slot, notification)
        } catch (e: SecurityException) {
            // notifications refusées entre-temps
        }
    }

    companion object {
        private const val CHANNEL = "minuteur"
        const val MAX_SLOT = 50
        private const val EXTRA_TEXT = "text"
        private const val EXTRA_SLOT = "slot"

        fun ensureChannel(context: Context) {
            val channel = NotificationChannel(CHANNEL, context.getString(R.string.timer_channel), NotificationManager.IMPORTANCE_HIGH)
            channel.description = context.getString(R.string.timer_channel_desc)
            channel.enableVibration(true)
            context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }

        private fun pending(context: Context, slot: Int, text: String?): PendingIntent =
            PendingIntent.getBroadcast(
                context, slot,
                Intent(context, TimerReceiver::class.java).putExtra(EXTRA_TEXT, text).putExtra(EXTRA_SLOT, slot),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )

        fun schedule(context: Context, slot: Int, text: String, seconds: Int) {
            val alarms = context.getSystemService(AlarmManager::class.java)
            val at = System.currentTimeMillis() + seconds * 1000L
            val exact = Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()
            try {
                if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(context, slot, text))
                else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(context, slot, text))
            } catch (e: SecurityException) {
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending(context, slot, text))
            }
        }

        fun cancel(context: Context, slot: Int) {
            context.getSystemService(AlarmManager::class.java).cancel(pending(context, slot, null))
            NotificationManagerCompat.from(context).cancel(slot)
        }
    }
}
