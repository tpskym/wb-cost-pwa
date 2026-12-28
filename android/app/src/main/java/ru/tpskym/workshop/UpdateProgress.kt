package ru.tpskym.workshop

import android.app.*
import android.content.Context
import android.content.Intent
import java.util.Locale

internal data class UpdateProgress(val version:String,val received:Long,val total:Long){
    val percent:Int?=if(total>0)(received*100/total).coerceIn(0,100).toInt() else null
    private fun mb(value:Long)=String.format(Locale.forLanguageTag("ru-RU"),"%.1f",value/1048576.0)
    val details:String get()=when{
        percent!=null -> "$percent% · ${mb(received)} из ${mb(total)} МБ"
        received>0 -> "Скачано ${mb(received)} МБ"
        else -> "Подключаемся…"
    }

    fun show(c:Context,verifying:Boolean=false){
        val manager=c.getSystemService(NotificationManager::class.java)
        if(!manager.areNotificationsEnabled())return
        val channel="apk_download"
        manager.createNotificationChannel(NotificationChannel(channel,"Скачивание обновлений",NotificationManager.IMPORTANCE_LOW))
        val click=PendingIntent.getActivity(c,78,Intent(c,MainActivity::class.java)
            .setAction("workshop.updates").addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val note=Notification.Builder(c,channel).setSmallIcon(R.drawable.workshop)
            .setColor(c.getColor(R.color.workshop_notification)).setContentIntent(click)
            .setCategory(Notification.CATEGORY_PROGRESS).setOnlyAlertOnce(true)
            .setShowWhen(false).setOngoing(true).setTimeoutAfter(120000)
            .setContentTitle(if(verifying)"Проверка Мастерской $version" else "Загрузка Мастерской $version")
            .setContentText(if(verifying)"Проверяем файл и подпись…" else details)
            .setProgress(100,percent?:0,verifying||percent==null)
        manager.notify(78,note.build())
    }
}
