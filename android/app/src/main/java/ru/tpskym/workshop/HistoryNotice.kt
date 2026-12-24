package ru.tpskym.workshop

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.work.WorkManager

// One visible notification for the user-initiated historical import, including network/backoff waits.
// Persist a stop marker before cancelling WorkManager. The WebView need not be alive for Stop to work.
internal object HistoryNotice {
    private const val channel="history-progress"
    private const val notification=82
    private const val stopAction="ru.tpskym.workshop.STOP_HISTORY"
    private fun prefs(c:Context)=c.getSharedPreferences("history-alerts",Context.MODE_PRIVATE)
    private fun manager(c:Context)=c.getSystemService(NotificationManager::class.java)
    fun stopped(c:Context,space:String,id:String)=id.isNotEmpty() && prefs(c).getString("stop-$space",null)==id
    fun enabled(c:Context):Boolean {
        val nm=manager(c)
        return nm.areNotificationsEnabled() && nm.getNotificationChannel(channel)?.importance!=NotificationManager.IMPORTANCE_NONE
    }
    fun clear(c:Context){
        prefs(c).edit().remove("active").apply()
        manager(c).cancel(notification)
    }
    fun update(app:Workshop,space:String,id:String,kind:String,done:Int,total:Int,detail:String,ask:Boolean){
        if(space!=app.keys.space)return
        if(id.isEmpty()||done>=total||stopped(app,space,id)){clear(app);return}
        val nm=manager(app)
        nm.createNotificationChannel(NotificationChannel(channel,"Загрузка истории",NotificationManager.IMPORTANCE_LOW))
        if(prefs(app).getString("active",null)!=id)prefs(app).edit().putString("active",id).apply()
        if(Build.VERSION.SDK_INT>=33 && app.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            if(ask)MainActivity.visible?.askForHistoryNotifications()
            return
        }
        if(!enabled(app))return
        val title=when(kind){"ads"->"Реклама Ozon";"money"->"Начисления";"finance"->"Финансы виджетов";else->"Заказы"}
        val flags=PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val open=PendingIntent.getActivity(app,notification,Intent(app,MainActivity::class.java)
            .setAction("workshop.history").putExtra("kind",kind),flags)
        val stop=PendingIntent.getBroadcast(app,notification,Intent(app,StopHistory::class.java)
            .setAction(stopAction).setData(android.net.Uri.parse("workshop://history/$id")),flags)
        val message=Notification.Builder(app,channel)
            .setSmallIcon(R.drawable.workshop).setColor(app.getColor(R.color.workshop_notification)).setOnlyAlertOnce(true).setOngoing(true)
            .setCategory(Notification.CATEGORY_PROGRESS).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentTitle("$title · загрузка истории").setContentText(detail)
            .setStyle(Notification.BigTextStyle().bigText(detail))
            .setProgress(total,done,false).setContentIntent(open)
            .addAction(Notification.Action.Builder(null,"Остановить",stop).build())
            .build()
        nm.notify(notification,message)
    }
    fun stop(app:Workshop,intent:Intent){
        val id=intent.data?.lastPathSegment?:return
        val space=app.keys.space
        if(intent.action!=stopAction || !app.keys.ready || prefs(app).getString("active",null)!=id)return
        if(!prefs(app).edit().putString("stop-$space",id).commit())return
        clear(app)
        WorkManager.getInstance(app).cancelUniqueWork("history-$space")
        app.engine?.pauseHistory(id)
    }
}
class StopHistory:BroadcastReceiver(){
    override fun onReceive(context:Context,intent:Intent){
        HistoryNotice.stop(context.applicationContext as Workshop,intent)
    }
}
