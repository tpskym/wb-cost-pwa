package ru.tpskym.workshop

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent

internal object DesktopUpdate {
    const val channel="desktop_updates"
    const val tag="desktop-update"
    private const val body="Доступна новая версия для компьютера. Откройте Мастерскую на компьютере, когда будет удобно."
    private val format=Regex("""(?:0|[1-9][0-9]{0,5})(?:\.(?:0|[1-9][0-9]{0,5})){2}""")

    fun version(data:Map<String,String>):String?=
        data["desktopVersion"]?.takeIf{data.size==1&&format.matches(it)}

    fun register(context:Context){
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(channel,"Обновления Мастерской",NotificationManager.IMPORTANCE_DEFAULT))
    }

    fun show(app:Workshop,version:String):Boolean {
        val manager=app.getSystemService(NotificationManager::class.java)
        if(!manager.areNotificationsEnabled()||manager.getNotificationChannel(channel)?.importance==NotificationManager.IMPORTANCE_NONE)return false
        val open=PendingIntent.getActivity(app,0,Intent(app,MainActivity::class.java).setAction(Intent.ACTION_MAIN),
            PendingIntent.FLAG_IMMUTABLE)
        val notification=Notification.Builder(app,channel)
            .setSmallIcon(R.drawable.workshop).setColor(app.getColor(R.color.workshop_notification))
            .setContentTitle("Мастерская · обновление $version")
            .setContentText(body).setStyle(Notification.BigTextStyle().bigText(body))
            .setContentIntent(open).setAutoCancel(true).build()
        // Match Firebase Messaging's notification ID so the background and foreground share one slot.
        manager.notify(tag,0,notification)
        return true
    }
}
