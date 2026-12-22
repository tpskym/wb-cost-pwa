package ru.tpskym.workshop

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.work.*
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

// Each request holds only the account fingerprint. The checkpoint lives with the report data.
internal fun Context.historyWork(space:String, policy:ExistingWorkPolicy, seconds:Long=0) =
    WorkManager.getInstance(this).enqueueUniqueWork("history-$space", policy,
        OneTimeWorkRequestBuilder<HistoryWorker>()
            .setInputData(workDataOf("space" to space))
            .setInitialDelay(seconds,TimeUnit.SECONDS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,1,TimeUnit.MINUTES)
            .build())

internal class HistoryRun {
    val id=UUID.randomUUID().toString()
    val done=CountDownLatch(1)
    @Volatile var delaySeconds=-1L
    fun finish(delay:Long){ delaySeconds=delay;done.countDown() }
}

class HistoryWorker(context:Context,params:WorkerParameters):Worker(context,params) {
    private val app=applicationContext as Workshop
    private val main=Handler(Looper.getMainLooper())
    private val run=HistoryRun()
    override fun doWork():Result {
        val space=inputData.getString("space")?:return Result.failure()
        main.post {
            if(isStopped || !app.keys.ready || app.keys.space!=space) run.finish(0)
            else app.reports().history(run)
        }
        try {
            if(!run.done.await(5,TimeUnit.MINUTES)||run.delaySeconds<0)return Result.retry()
            if(!isStopped && run.delaySeconds>0) {
                app.historyWork(space,ExistingWorkPolicy.APPEND_OR_REPLACE,run.delaySeconds.coerceIn(1,86400))
                    .result.get(15,TimeUnit.SECONDS)
            }
            return Result.success()
        }catch(e:Exception){return Result.retry()}
        finally{ main.post { app.engine?.stopHistory(run) } }
    }
    override fun onStopped(){ main.post { app.engine?.stopHistory(run) } }
}
