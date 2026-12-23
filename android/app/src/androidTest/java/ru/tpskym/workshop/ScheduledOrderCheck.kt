package ru.tpskym.workshop

import android.app.Instrumentation
import android.app.NotificationManager
import android.content.Intent
import android.os.Bundle
import androidx.work.*
import org.json.JSONObject
import java.net.*
import java.io.*
import java.time.*
import java.util.concurrent.TimeUnit

/** Exercise WorkManager, not an explicit WebView sync or the probe. No real API traffic. */
internal fun Instrumentation.checkScheduledOrder(app:Workshop,result:Bundle){
    check(app.packageName.endsWith(".debug")&&OrderNotice.enabled(app)&&MainActivity.visible==null)
    val now=Instant.now()
    val keys=Keys(wb="test-only",client=System.currentTimeMillis().toString(),ozon="test-only")
    val file=File(File(app.noBackupFilesDir,keys.space).apply{mkdirs()},"reports.json")
    val today=LocalDate.now(ZoneId.of("Europe/Moscow"))
    val stamp=System.currentTimeMillis()
    val wb=(1..7).joinToString(","){i->
        """{"day":"${today.minusDays(i.toLong())}","updatedAt":"$now","items":[{"quantity":$i,"article":"demo","paid":100}]}"""
    }
    val oz=(0..7).joinToString(","){i->
        """{"date":"${today.minusDays(i.toLong())}","updatedAt":"$now","rows":[],"refunds":[],"total":0,"buyoutRevenue":100,"buyouts":[{"quantity":${8-i},"article":"demo","paid":100}]}"""
    }
    file.writeText("""{"catalogueStamp":$stamp,"alertsSince":${stamp-60000},"products":[{"sku":"demo","name":"Демо"}],
        "wbBuyouts":{"days":[$wb],"preview":{"day":"$today","updatedAt":"$now","items":[]}},"ozonAnalytics":{"accounts":[{"clientId":"${keys.client}","days":[$oz]}]}}""")
    val hits=java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    URL.setURLStreamHandlerFactory{protocol->
        if(protocol!="https")null else object:URLStreamHandler(){
            override fun openConnection(url:URL):URLConnection=object:HttpURLConnection(url){
                override fun connect(){}
                override fun disconnect(){}
                override fun usingProxy()=false
                override fun getOutputStream()=ByteArrayOutputStream()
                override fun getResponseCode():Int{
                    hits.add(url.path)
                    return if(url.path.contains("/fbo/"))403 else 200
                }
                override fun getErrorStream()="{}".byteInputStream()
                override fun getInputStream():InputStream=when(url.path){
                    "/api/v3/orders"->"""{"orders":[{"id":42,"article":"demo","createdAt":"$now","price":15000,"currencyCode":643}],"next":0}"""
                    "/api/v3/orders/status"->"""{"orders":[{"id":42,"wbStatus":"waiting","supplierStatus":"new"}]}"""
                    "/api/v1/supplier/orders"->"[]"
                    "/v4/posting/fbs/list"->"""{"postings":[{"posting_number":"mock","created_at":"$now","status":"awaiting_packaging","products":[{"offer_id":"demo","price":"249","quantity":2}]}],"has_next":false}"""
                    else->"{}"
                }.byteInputStream()
            }
        }
    }
    runOnMainSync{app.keys=keys}
    val work=WorkManager.getInstance(app)
    val request=OneTimeWorkRequestBuilder<ReportWorker>().build()
    work.enqueue(request).result.get(5,TimeUnit.SECONDS)
    for(i in 1..300){
        if(work.getWorkInfoById(request.id).get(5,TimeUnit.SECONDS)?.state?.isFinished==true)break
        Thread.sleep(100)
    }
    val state=work.getWorkInfoById(request.id).get(5,TimeUnit.SECONDS)?.state
    val summary=OrderChecks.status(app,keys.space).orEmpty()
    check(state==WorkInfo.State.SUCCEEDED&&"3 из 4" in summary&&"Ozon FBO · нет доступа" in summary){"$state $summary $hits"}
    check(MainActivity.visible==null&&OrderWake.description(app)!=null)
    val nm=app.getSystemService(NotificationManager::class.java)
    val ids=setOf("ozon-fbs:mock","wb-fbs:42")
    check(nm.activeNotifications.map{it.tag}.containsAll(ids)){"no notifications: $hits"}
    for(i in 1..50){
        if(JSONObject(file.readText()).getJSONArray("orderOutbox").length()==0)break
        Thread.sleep(100)
    }
    val db=JSONObject(file.readText())
    check(db.getJSONArray("orderSnapshots").length()==3&&db.getJSONArray("orderOutbox").length()==0)
    result.putString("worker","PASS 3/4, two notifications before activity, WB status, Ozon FBO failure isolated, saved and acknowledged")
    ids.forEach{nm.cancel(it,91)}
    // Simulate expiration of the last waiter in a detached background engine.
    val retry=ReportRun()
    runOnMainSync{
        val old=app.reports()
        val expired=ReportRun(scope="buyouts")
        old.sync(expired)
        old.forget(expired,timedOut=true)
        check(app.engine==null)
        app.reports().sync(retry)
    }
    check(retry.done.await(25,TimeUnit.SECONDS)&&retry.orderResult?.contains("3 из 4")==true)
    check(nm.activeNotifications.none{it.tag in ids})
    result.putString("retry","PASS recovery after simulated worker timeout without duplicate alerts")
    startActivitySync(Intent(app,MainActivity::class.java).setAction("workshop.buyouts").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    Thread.sleep(1700)
    val web=Engine::class.java.getDeclaredField("web").apply{isAccessible=true}.get(app.engine) as android.webkit.WebView
    val value=java.util.concurrent.CompletableFuture<String>()
    runOnMainSync{
        web.evaluateJavascript("""(()=>{const c=document.querySelector('#buyout-chart');
            return [c.querySelectorAll('.h-order').length,c.querySelector('.bar-head b').textContent,
            c.querySelector('.buyout-coverage').textContent.includes('64 шт.'),c.getBoundingClientRect().top>=-1&&c.getBoundingClientRect().top<innerHeight,c.scrollWidth<=c.clientWidth+1]})()"""){value.complete(it)}
    }
    val metrics=value.get(4,TimeUnit.SECONDS)
    val image=uiAutomation.takeScreenshot()
    if(image!=null){
        File(app.cacheDir,"buyouts.png").outputStream().use{image.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)}
        image.recycle()
    }
    check(metrics=="""[7,"56 шт.",true,true,true]"""){"chart $metrics"}
    result.putString("result","PASS widget route, 56 weekly, 64 all-time, chart width")
}
