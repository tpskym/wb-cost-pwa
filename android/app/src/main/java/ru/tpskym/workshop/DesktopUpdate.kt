package ru.tpskym.workshop

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent

internal object AndroidUpdate {
    // Keep the channel ID so existing devices retain their notification settings.
    const val channel="desktop_updates"
    const val tag="android-update"
    const val field="androidVersion"
    private const val body="Доступно обновление приложения. Нажмите, чтобы открыть Мастерскую и проверить версию."

    fun newer(version:String?):Boolean =
        version!=null && (Versions.code("android-v$version")?:0L)>BuildConfig.VERSION_CODE

    fun version(data:Map<String,String>):String?=
        data[field]?.takeIf{data.size==1 && newer(it)}

    fun register(context:Context){
        val manager=context.getSystemService(NotificationManager::class.java)
        manager.cancel("desktop-update",0)
        manager.createNotificationChannel(
            NotificationChannel(channel,"Обновления Мастерской",NotificationManager.IMPORTANCE_DEFAULT))
    }

    fun show(app:Workshop,version:String):Boolean {
        val manager=app.getSystemService(NotificationManager::class.java)
        if(!manager.areNotificationsEnabled()||manager.getNotificationChannel(channel)?.importance==NotificationManager.IMPORTANCE_NONE)return false
        val open=PendingIntent.getActivity(app,82,Intent(app,MainActivity::class.java)
            .setAction(Intent.ACTION_MAIN).putExtra(field,version),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification=Notification.Builder(app,channel)
            .setSmallIcon(R.drawable.workshop).setColor(app.getColor(R.color.workshop_notification))
            .setContentTitle("Мастерская · Android $version")
            .setContentText(body).setStyle(Notification.BigTextStyle().bigText(body))
            .setContentIntent(open).setAutoCancel(true).build()
        // Match Firebase Messaging's notification ID so the background and foreground share one slot.
        manager.notify(tag,0,notification)
        return true
    }
}
