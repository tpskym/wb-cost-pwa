package ru.tpskym.workshop

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import androidx.work.*
import java.util.concurrent.TimeUnit

internal const val checkInterval=15*60*1000L
internal fun backupDue(last:Long,now:Long)=last<=0 || now<last || now-last>=checkInterval

// One inexact backup alarm, including while idle. The actual work belongs to
// WorkManager and still requires a network. No exact alarm or permanent service.
class OrderWake: BroadcastReceiver() {
    companion object {
        private const val wake="ru.tpskym.workshop.CHECK_OVERDUE"
        private fun prefs(app:Workshop)=app.getSharedPreferences("order-checks",Context.MODE_PRIVATE)
        private fun wanted(app:Workshop)=(app.keys.client.isNotEmpty()||app.keys.wb.isNotEmpty())&&OrderNotice.enabled(app)
        private fun last(app:Workshop)=prefs(app).getLong("start-"+app.keys.space,0)
        fun due(app:Workshop)=backupDue(last(app),System.currentTimeMillis())
        @Synchronized fun claim(app:Workshop,space:String,backup:Boolean):Boolean {
            if(space!=app.keys.space)return false
            // A delayed backup and the regular job may both become runnable on reconnect.
            val now=System.currentTimeMillis()
            if(backup && !due(app) || !backup && now-last(app) in 0L..(checkInterval-60_000L))return false
            prefs(app).edit().putLong("start-"+space,System.currentTimeMillis()).putBoolean("backup-"+space,backup).apply()
            arm(app,force=true)
            return true
        }
        fun description(app:Workshop):String? {
            val time=last(app)
            if(time==0L)return null
            val source=if(prefs(app).getBoolean("backup-"+app.keys.space,false))"Резервный запуск" else "Запуск по расписанию"
            return source+" · "+java.time.format.DateTimeFormatter.ofPattern("dd.MM HH:mm")
                .withZone(java.time.ZoneId.systemDefault()).format(java.time.Instant.ofEpochMilli(time))
        }
        @Synchronized fun arm(app:Workshop,retry:Boolean=false,force:Boolean=false) {
            val manager=app.getSystemService(AlarmManager::class.java)
            val signal=PendingIntent.getBroadcast(app,135,Intent(app,OrderWake::class.java).setAction(wake),PendingIntent.FLAG_IMMUTABLE)
            if(!wanted(app)){
                manager.cancel(signal)
                prefs(app).edit().remove("deadline").apply()
                return
            }
            // App startup and screen rotations must not move an existing deadline forward.
            val left=if(retry)checkInterval+60_000L else (last(app)+checkInterval+60_000L-System.currentTimeMillis()).coerceIn(60_000L,checkInterval+60_000L)
            val now=SystemClock.elapsedRealtime()
            val old=prefs(app).getLong("deadline",0)
            if(!force && !retry && old>now && old<=now+left)return
            manager.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP,now+left,signal)
            prefs(app).edit().putLong("deadline",now+left).apply()
        }
    }

    override fun onReceive(context:Context,intent:Intent){
        val app=context.applicationContext as Workshop
        if(!wanted(app))return
        if(intent.action!=wake || !due(app)){arm(app,force=true);return}
        // With no network there should be just one pending check and no wakeup loop.
        arm(app,retry=true)
        val pending=goAsync()
        val request=OneTimeWorkRequestBuilder<ReportWorker>()
            .setInputData(workDataOf("backup" to true,"account" to app.keys.space))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        try{
            WorkManager.getInstance(app).enqueueUniqueWork("overdue-orders-"+app.keys.space,ExistingWorkPolicy.KEEP,request)
                .result.addListener({pending?.finish()},context.mainExecutor)
        }catch(e:RuntimeException){pending?.finish()}
    }
}

internal const val probeDelayMinutes=10L

// The diagnostic notification is independent of connectivity and new orders.
class OrderProbe(context:Context,params:WorkerParameters):Worker(context,params) {
    companion object {
        private fun prefs(app:Workshop)=app.getSharedPreferences("order-checks",Context.MODE_PRIVATE)
        private val format=java.time.format.DateTimeFormatter.ofPattern("HH:mm:ss")
        private fun clock(time:Long)=format.withZone(java.time.ZoneId.systemDefault()).format(java.time.Instant.ofEpochMilli(time))
        fun status(app:Workshop)=prefs(app).getString("probe-"+app.keys.space,null)
        @Synchronized fun schedule(app:Workshop):java.util.UUID {
            val space=app.keys.space
            val due=System.currentTimeMillis()+TimeUnit.MINUTES.toMillis(probeDelayMinutes)
            val work=OneTimeWorkRequestBuilder<OrderProbe>().setInitialDelay(probeDelayMinutes,TimeUnit.MINUTES)
                .setInputData(workDataOf("space" to space,"due" to due)).build()
            prefs(app).edit().putString("probe-id-$space",work.id.toString())
                .putString("probe-$space","Сверните приложение. Тест запланирован на ${clock(due)}. Android может задержать запуск.").apply()
            WorkManager.getInstance(app).enqueueUniqueWork("order-probe-$space",ExistingWorkPolicy.REPLACE,work)
            return work.id
        }
    }
    override fun doWork():Result {
        val app=applicationContext as Workshop
        val space=inputData.getString("space")?:return Result.failure()
        fun current()=!isStopped && space==app.keys.space && prefs(app).getString("probe-id-$space",null)==id.toString()
        if(!current())return Result.success()
        val background=MainActivity.visible==null
        val mode=if(background)"в фоне" else "при открытом приложении"
        val text="План ${clock(inputData.getLong("due",0))} · запуск ${clock(System.currentTimeMillis())} $mode"
        val line=org.json.JSONObject().put("name",text).put("quantity",1)
        val posted=runCatching{OrderNotice.show(app,space,org.json.JSONObject().put("source","probe")
            .put("id",id.toString()).put("lines",org.json.JSONArray().put(line)),true)}.getOrDefault(false)
        val summary=if(posted)text else "$text. Не удалось опубликовать уведомление"
        fun save(result:String)=synchronized(Companion){
            if(current())prefs(app).edit().putString("probe-$space","$summary. $result").apply()
        }
        val network=app.getSystemService(android.net.ConnectivityManager::class.java)
        when {
            !background->save("Для проверки в фоне повторите тест и сверните приложение.")
            !app.keys.ready->save("Нет ключей для проверки заказов.")
            network.activeNetwork==null->save("Нет сети, заказы не проверены.")
            else->{
                save("Идёт проверка заказов…")
                val run=ReportRun(diagnostic=true)
                var timedOut=false
                try {
                    app.mainExecutor.execute {if(current())app.reports().sync(run) else run.finish(0)}
                    val finished=run.done.await(6,TimeUnit.MINUTES)
                    timedOut=!finished
                    save(run.orderResult?:if(finished)"Завершилось другое обновление. Отдельная проверка в фоне не подтверждена." else "Время проверки истекло.")
                } finally {
                    app.mainExecutor.execute{app.engine?.forget(run,timedOut)}
                }
            }
        }
        return Result.success()
    }
}
