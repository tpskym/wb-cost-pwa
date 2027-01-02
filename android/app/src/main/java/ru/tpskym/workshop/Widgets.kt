package ru.tpskym.workshop

import android.app.PendingIntent
import android.appwidget.*
import android.content.*
import android.graphics.*
import android.os.*
import android.os.SystemClock
import android.util.AtomicFile
import android.widget.RemoteViews
import android.view.View
import androidx.work.*
import org.json.JSONObject
import java.io.File
import java.time.*
import java.time.format.DateTimeFormatter
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private val zone=ZoneId.of("Europe/Moscow")
private val widgetTypes=listOf(Advertising::class.java,Sales::class.java,Wildberries::class.java,Ozon::class.java,
    Trend::class.java,WbTrend::class.java,OzonTrend::class.java,Rolling::class.java,WbRolling::class.java,OzonRolling::class.java,TodayOrders::class.java,
    CartTrend::class.java,CombinedTrend::class.java,OzonPromotion::class.java,TodayFinance::class.java,CurrentFinance::class.java,PreviousFinance::class.java,BuyoutTrend::class.java)
private val layouts=listOf(R.layout.preview_ads,R.layout.preview_sales,R.layout.preview_wb,R.layout.preview_ozon,
        R.layout.preview_trend,R.layout.preview_wb_trend,R.layout.preview_ozon_trend,R.layout.preview_rolling,
        R.layout.preview_wb_rolling,R.layout.preview_ozon_rolling,R.layout.preview_today,
        R.layout.preview_cart,R.layout.preview_combined,R.layout.preview_promotion,R.layout.preview_finance,
        R.layout.preview_finance_current,R.layout.preview_finance_previous,R.layout.preview_buyouts)
private fun Workshop.registerPreviews(){
    if(Build.VERSION.SDK_INT<35)return
    val prefs=getSharedPreferences("previews",Context.MODE_PRIVATE)
    val manager=AppWidgetManager.getInstance(this)
    widgetTypes.forEachIndexed { index,type ->
        if(prefs.getInt(type.name,0)!=BuildConfig.VERSION_CODE)runCatching {
            if(manager.setWidgetPreview(ComponentName(this,type),AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN,
                RemoteViews(packageName,layouts[index])))prefs.edit().putInt(type.name,BuildConfig.VERSION_CODE).apply()
        }
    }
}
internal fun Context.hasCartWidgets():Boolean {
    val manager=AppWidgetManager.getInstance(this)
    return listOf(CartTrend::class.java,CombinedTrend::class.java).any{
        manager.getAppWidgetIds(ComponentName(this,it)).isNotEmpty()
    }
}
internal fun Context.hasFinanceWidgets():Boolean =
    widgetTypes.slice(14..16).any { AppWidgetManager.getInstance(this).getAppWidgetIds(ComponentName(this,it)).isNotEmpty() }
internal fun Context.hasWidgets():Boolean {
    val manager=AppWidgetManager.getInstance(this)
    return widgetTypes.any{manager.getAppWidgetIds(ComponentName(this,it)).isNotEmpty()}
}
internal fun Workshop.schedule(){
    Thread { registerPreviews();refreshWidgets() }.start()
    val wm=WorkManager.getInstance(this)
    val net=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
    if(!hasWidgets())wm.cancelUniqueWork("reports")
    else wm.enqueueUniquePeriodicWork("reports",ExistingPeriodicWorkPolicy.KEEP,
        PeriodicWorkRequestBuilder<ReportWorker>(15,TimeUnit.MINUTES).setConstraints(net).build())
    wm.enqueueUniquePeriodicWork("releases",ExistingPeriodicWorkPolicy.KEEP,
        PeriodicWorkRequestBuilder<UpdateWorker>(24,TimeUnit.HOURS).setConstraints(net).build())
}
internal fun refreshAction(c:Context,type:Class<*>,id:Int):PendingIntent =
    PendingIntent.getBroadcast(c,id,Intent(c,type).setAction("workshop.refresh")
        .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

private fun beginFeedback(app:Workshop,id:Int,token:String,timeout:Long=TimeUnit.MINUTES.toMillis(7),direct:ReportRun?=null):Boolean {
    if(!WidgetFeedback.begin(id,token,System.currentTimeMillis(),android.os.SystemClock.uptimeMillis(),direct))return false
    app.refreshWidgets(id)
    Handler(Looper.getMainLooper()).postDelayed({
        if(WidgetFeedback.finish(id,token,"Таймаут"))app.refreshWidgets(id)
    },timeout)
    return true
}
private fun endFeedback(app:Workshop,id:Int,token:String,problem:String){
    Handler(Looper.getMainLooper()).postAtTime({
        if(WidgetFeedback.finish(id,token,problem))app.refreshWidgets(id)
    // Android can dispatch a duplicate broadcast only after goAsync finishes.
    // Keep the spinner active through that delivery, never debounce a new visible tap.
    },maxOf(WidgetFeedback.state(id).visibleSince+950,SystemClock.uptimeMillis()+200))
}
internal class ReportRun(val diagnostic:Boolean=false,val scope:String="",val priorityRead:Boolean=false) {
    val done=CountDownLatch(1)
    @Volatile var retrySeconds=0
    fun finish(delay:Int){retrySeconds=delay;done.countDown()}
}
class ReportWorker(context:Context,params:WorkerParameters):Worker(context,params) {
    override fun doWork():Result {
        val app=applicationContext as Workshop
        val manual=inputData.getBoolean("manual",false)
        val backup=inputData.getBoolean("backup",false)
        if(backup)return Result.success()
        if(manual && inputData.getString("account")!=app.keys.space)return Result.success()
        val space=app.keys.space
        val retrySpace=inputData.getString("retrySpace")
        if(retrySpace!=null && retrySpace!=space)return Result.success()
        val widget=inputData.getInt("widget",0)
        val token=inputData.getString("token")?:id.toString()
        val scope=inputData.getString("scope")?:if(inputData.getBoolean("financeOnly",false))"finance" else ""
        if(widget!=0){
            val provider=AppWidgetManager.getInstance(app).getAppWidgetInfo(widget)?.provider?:return Result.success()
            val index=widgetTypes.indexOfFirst{ComponentName(app,it)==provider}
            if(index<0||widgetScope(index)!=scope)return Result.success()
        }
        val fast=priorityWidget(scope) && (manual || retrySpace!=null)
        val clicked=inputData.getLong("clicked",SystemClock.elapsedRealtime())
        fun remaining()=widgetRemaining(clicked,SystemClock.elapsedRealtime())
        var problem=""
        var timedOut=false
        val main=Handler(Looper.getMainLooper())
        val run=ReportRun(scope=scope,priorityRead=fast)
        fun retryAfter(seconds:Int) {
            // One network-constrained retry per cycle, never a self-rescheduling chain.
            if(retrySpace!=null || seconds !in 1..899 || isStopped || app.keys.space!=space)return
            WorkManager.getInstance(app).enqueueUniqueWork("reports-retry-$space-$scope-$widget",if(fast)ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP,
                OneTimeWorkRequestBuilder<ReportWorker>()
                    .setInputData(workDataOf("retrySpace" to space,"scope" to scope,"widget" to widget,"token" to token))
                    .setInitialDelay(seconds.toLong(),TimeUnit.SECONDS)
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .build())
        }
        if(fast){
            val state=WidgetFeedback.state(widget)
            if(state.token.isNotEmpty() && state.token!=token)return Result.success()
            // If the process survived, the receiver already launched this exact
            // request. Stay alive for it and schedule at most one network retry.
            // If Android restarted us there is no latch; restore via normal sync.
            if(manual)WidgetFeedback.direct(widget,token)?.let { direct ->
                val done=direct.done.await(remaining(),TimeUnit.MILLISECONDS)
                if(WidgetFeedback.direct(widget,token)===direct)retryAfter(if(done)direct.retrySeconds else 65)
                return Result.success()
            }
        }
        if(manual && fast){
            val state=WidgetFeedback.state(widget)
            if(remaining()==0L){
                if(WidgetFeedback.finish(widget,token,"Таймаут") || state.token.isEmpty())app.refreshWidgets(widget)
                return Result.success()
            }
            // Restore the spinner only after a process restart, never after expiry.
            if(state.token!=token)beginFeedback(app,widget,token,remaining())
            else if(!state.loading)return Result.success()
        }else if(manual)beginFeedback(app,widget,token)
        try {
            if(scope=="live" && (retrySpace?:inputData.getString("account"))!=space)return Result.success()
            if(!app.keys.ready || scope!="live" && !app.hasWidgets())return Result.success()
            if(scope.isEmpty())app.refreshWidgets()
            val cm=app.getSystemService(android.net.ConnectivityManager::class.java)
            // The connectivity callback can arrive just before the new route becomes usable.
            if(retrySpace!=null){
                val deadline=android.os.SystemClock.elapsedRealtime()+5000L
                do {
                    if(isStopped || app.keys.space!=space)return Result.success()
                    Thread.sleep(500)
                } while(cm.activeNetwork==null && android.os.SystemClock.elapsedRealtime()<deadline)
            }
            val first=LocalDate.now(zone).dayOfMonth==1
            val local=scope=="previous"&&!first||scope=="current"&&first
            if(!local&&cm.activeNetwork==null){
                problem="Нет сети"
                if(retrySpace!=null && runAttemptCount==0)return Result.retry()
                retryAfter(1)
                return Result.success()
            }
            main.post {
                if(isStopped || app.keys.space!=space || fast && remaining()==0L)run.finish(0)
                else app.reports().sync(run)
            }
            val budget=if(fast)remaining() else TimeUnit.MINUTES.toMillis(6)
            if(run.done.await(budget,TimeUnit.MILLISECONDS) && (!fast || remaining()>0L)){
                if(retrySpace!=null)WidgetFeedback.recovered(widget,token)
                retryAfter(run.retrySeconds)
            }
            else {
                timedOut=true
                problem="Таймаут"
                retryAfter(65)
            }
            return Result.success()
        } finally {
            main.post { app.engine?.forget(run,timedOut) }
            if(app.keys.space==space){
                if(manual)endFeedback(app,widget,token,problem)
                else if(scope.isNotEmpty())app.refreshWidgets(widget)
            }
        }
    }
}
private fun file(app:Context,space:String)=AtomicFile(File(app.noBackupFilesDir,"widget-$space.json"))
@Synchronized internal fun saveSnapshot(app:Workshop,space:String,value:String,scoped:Boolean=false) {
    if(space!=app.keys.space)return
    WidgetFeedback.writeFailed=runCatching {
        val target=file(app,space)
        val data=JSONObject(value)
        // Initial draws precede the Firebase read. Retain the last known time only as cached.
        if(!data.has("server"))runCatching{JSONObject(String(target.readFully())).optJSONObject("server")}
            .getOrNull()?.let{data.put("server",it.put("offline",true))}
        target.replace(data.toString().toByteArray())
    }.isFailure
    if(!scoped)app.refreshWidgets()
}
@Synchronized internal fun Workshop.serverSnapshot(space:String):JSONObject? {
    if(space!=keys.space)return null
    return runCatching{JSONObject(String(file(this,space).readFully())).optJSONObject("server")}.getOrNull()
}

internal fun serverLate(at:Long,now:Long)=at>0 && now-at>20*60_000L
internal fun serverTime(at:Long):String=if(at<=0)"нет данных" else
    DateTimeFormatter.ofPattern("dd.MM.yyyy HH:mm").withZone(zone).format(Instant.ofEpochMilli(at))

internal fun serverWidget(server:JSONObject?,updated:String,now:Long):String {
    val r=server?.optJSONObject("recovery")
    return when {
        server?.optBoolean("offline")==true->"Нет связи · сохранено"
        serverLate(server?.optLong("at")?:0,now)->"Сервер · задержка"
        r!=null&&!r.optBoolean("complete")->"Сервер · догрузка ${r.optInt("done")}/${r.optInt("total")}"
        else->"Сервер · "+updated.removePrefix("Обновлено в ")
    }
}
internal fun Workshop.queueLiveRefresh(space:String) {
    if(space!=keys.space)return
    val job=OneTimeWorkRequestBuilder<ReportWorker>()
        .setInputData(workDataOf("account" to space,"scope" to "live"))
        .setInitialDelay(2,TimeUnit.SECONDS)
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .build()
    WorkManager.getInstance(this).enqueueUniqueWork("live-$space",ExistingWorkPolicy.REPLACE,job)
}
@Synchronized internal fun Workshop.refreshWidgets(only:Int=0){
    val manager=AppWidgetManager.getInstance(this)
    val data=runCatching{JSONObject(String(file(this,keys.space).readFully()))}.getOrElse{JSONObject()}
    widgetTypes.forEachIndexed{index,type->
        val ids=manager.getAppWidgetIds(ComponentName(this,type))
        for(id in ids)if(only==0||only==id)manager.updateAppWidget(id,widgetView(this,index,data,id))
    }
}
private class Graph(val stems:IntArray,val amounts:IntArray,val dates:IntArray,val sum:Int?=null)
private val mainGraph=Graph(intArrayOf(R.id.stem0,R.id.stem1,R.id.stem2,R.id.stem3,R.id.stem4,R.id.stem5,R.id.stem6),
    intArrayOf(R.id.amount0,R.id.amount1,R.id.amount2,R.id.amount3,R.id.amount4,R.id.amount5,R.id.amount6),
    intArrayOf(R.id.date0,R.id.date1,R.id.date2,R.id.date3,R.id.date4,R.id.date5,R.id.date6))
private val ordersGraph=Graph(intArrayOf(R.id.ordersstem0,R.id.ordersstem1,R.id.ordersstem2,R.id.ordersstem3,R.id.ordersstem4,R.id.ordersstem5,R.id.ordersstem6),
    intArrayOf(R.id.ordersamount0,R.id.ordersamount1,R.id.ordersamount2,R.id.ordersamount3,R.id.ordersamount4,R.id.ordersamount5,R.id.ordersamount6),
    intArrayOf(R.id.ordersdate0,R.id.ordersdate1,R.id.ordersdate2,R.id.ordersdate3,R.id.ordersdate4,R.id.ordersdate5,R.id.ordersdate6),R.id.ordersSum)
private val cartGraph=Graph(intArrayOf(R.id.cartstem0,R.id.cartstem1,R.id.cartstem2,R.id.cartstem3,R.id.cartstem4,R.id.cartstem5,R.id.cartstem6),
    intArrayOf(R.id.cartamount0,R.id.cartamount1,R.id.cartamount2,R.id.cartamount3,R.id.cartamount4,R.id.cartamount5,R.id.cartamount6),
    intArrayOf(R.id.cartdate0,R.id.cartdate1,R.id.cartdate2,R.id.cartdate3,R.id.cartdate4,R.id.cartdate5,R.id.cartdate6),R.id.cartSum)
private fun RemoteViews.plot(d:JSONObject,rolling:Boolean,color:Int,graph:Graph=mainGraph,seriesKey:String=if(rolling)"smooth" else "bars"){
    val series=d.optJSONArray(seriesKey)
    val last=runCatching{LocalDate.parse(d.getString("day"))}.getOrElse { LocalDate.now(zone) }
    val values=List(7){i->series?.optDouble(series.length()-7+i,Double.NaN)?.takeIf{it.isFinite()}}
    val bmp=Bitmap.createBitmap(672,80,Bitmap.Config.ARGB_8888)
    val canvas=Canvas(bmp).apply { scale(2f,2f) }
    val brush=Paint(Paint.ANTI_ALIAS_FLAG).apply{this.color=color}
    val scale=36f/(values.filterNotNull().maxOrNull()?.toFloat()?.takeIf{it>0}?:1f)
    val fmt=DateTimeFormatter.ofPattern("dd.MM")
    values.forEachIndexed{i,v->
        val day=last.minusDays(6L-i)
        val label=when{
            v==null->"—"
            rolling->String.format(java.util.Locale.forLanguageTag("ru"),"%.1f",v)
            else->v.toLong().toString()
        }
        setTextViewText(graph.amounts[i],label)
        setTextViewText(graph.dates[i],day.format(fmt))
        if(v!=null){
            val x=24f+48*i
            val y=34f-v.toFloat()*scale*(28f/36f)
            if(v>0){
                brush.alpha=46
                canvas.drawRoundRect(x-5,y,x+5,39f,2f,2f,brush)
            }
            brush.alpha=255
            if(i==6 && day==LocalDate.now(zone)){
                brush.xfermode=android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.CLEAR)
                canvas.drawCircle(x,y,5f,brush)
                brush.xfermode=null
                brush.style=Paint.Style.STROKE
                brush.strokeWidth=2f
                canvas.drawCircle(x,y,5f,brush)
            }else canvas.drawCircle(x,y,5f,brush)
        }
    }
    graph.stems.forEachIndexed { i,id ->
        setImageViewBitmap(id,Bitmap.createBitmap(bmp,32+96*i,0,32,80))
    }
    graph.sum?.let{ id->
        val sum=if(values.all{it!=null})values.filterNotNull().sum().toLong().toString() else "—"
        setTextViewText(id,"$sum за 7 дней")
    }
}
internal fun widgetView(c:Context,index:Int,db:JSONObject,widgetId:Int=0):RemoteViews {
    if(index in 15..16)return financeMonthView(c,db,index==16,widgetId,LocalDate.now(zone))
    val buyouts=index==17
    val finance=index==14
    val promotion=index==13
    val ad=index==0 || promotion
    val cart=index==11
    val combined=index==12
    val part=if(cart||combined||finance||buyouts)0 else (index-1).coerceAtLeast(0)%3
    val rolling=index in 7..9
    val created=index==10
    val chart=index in 4..9||buyouts
    val section=when {
        buyouts->"buyouts"
        finance->"finance"
        combined->"combined"
        cart->"cart"
        created->"created"
        ad->"ads"
        else->listOf("all","wb","ozon")[part]
    }
    val d=db.optJSONObject(section)?:JSONObject()
    val today=LocalDate.now(zone)
    val expected=if(finance)today.minusDays(1) else today
    val current=d.optString("day")==expected.toString() && (!finance || d.optInt("taxRate")==4)
    val stamp=d.optLong("stamp",0)
    val view=RemoteViews(c.packageName,layouts[index])
    val accent=0xff246850.toInt()
    val feedback=WidgetFeedback.state(widgetId)
    val loading=feedback.loading
    val manual=feedback.start
    view.setViewVisibility(R.id.loading,if(loading)View.VISIBLE else View.GONE)
    view.setViewVisibility(R.id.refresh,if(loading)View.GONE else View.VISIBLE)
    val keys=(c.applicationContext as Workshop).keys
    val connected=when{
        ad->keys.client.isNotBlank()
        created || part==0->keys.wb.isNotBlank() || keys.client.isNotBlank()
        part==1->keys.wb.isNotBlank()
        else->keys.client.isNotBlank()
    }
    val updated=widgetStatus(loading,connected,stamp,current,d.optBoolean("partial"),
        d.optBoolean("failed"),d.optString("reason",""),manual,feedback.problem,WidgetFeedback.writeFailed,showAge=buyouts||index in 1..10||combined)
    view.setTextViewText(R.id.fresh,if(finance && !current && !loading && connected && feedback.problem.isBlank())"Ждём отчёт за вчера" else updated)
    if(current&&!loading&&updated.startsWith("Обновлено в ")){
        val label=if(d.optBoolean("live"))serverWidget(db.optJSONObject("server"),updated,System.currentTimeMillis())
            else updated.removePrefix("Обновлено в ")
        if(buyouts)view.setTextViewText(R.id.fresh,
            "За ${d.optInt("days")} дн. · сегодня предварительно · "+label.removeSuffix(" МСК"))
        else if(d.optBoolean("live"))view.setTextViewText(R.id.fresh,label)
    }
    if(finance){
        view.setInt(R.id.financeTotal,"setBackgroundResource",if(current && d.optLong("net")<0)R.drawable.badge_loss else R.drawable.badge_4)
        val label=d.optString("costLabel","").takeIf{current && it.isNotBlank()}?:"Себестоимость выкупов"
        view.setTextViewText(R.id.n5,label)
    }
    val fields=when {
        finance->listOf("wbCredit","wbHeld","ozonCredit","ozonHeld","cost","tax","net")
        promotion->promotionFields
        combined->emptyList()
        cart->listOf("today","yesterday","avg","total","peak")
        created->listOf("total","wb","ozon")
        ad->listOf("views","cart","orders","modelOrders","ratio")
        else->listOf("today","rank","avg","total","rolling")
    }
    val cells=listOf(R.id.c1,R.id.c2,R.id.c3,R.id.c4,R.id.c5,R.id.c6,R.id.c7,R.id.c8)
    fields.forEachIndexed { i,k->
        val text=if(finance)promotionValue("sales",if(current && !d.isNull(k))d.optDouble(k)/100.0 else null)
            else if(promotion)promotionValue(k,if(current && !d.isNull(k))d.optDouble(k) else null)
            else if(d.isNull(k)||(!current&&(buyouts||created||cart||ad||i==0||i==1||i==4))) "—" else d.getString(k).replace('.',',')+if(k=="ratio")"%" else ""
        val label=if(k=="rank" && text!="—")text+"/"+d.optInt("days") else text
        view.setTextViewText(cells[i],label)
    }
    val cartColor=0xff156560.toInt()
    if(buyouts)view.setTextViewText(R.id.market,when{
        keys.wb.isBlank()->"Ozon"
        keys.client.isBlank()->"WB"
        else->"WB + Ozon"
    })
    if(chart){
        val daily=buyouts || !rolling
        val ink=when {
            buyouts->0xff48649b.toInt()
            daily->0xff246850.toInt()
            else->accent
        }
        view.plot(if(daily&&!current)JSONObject().put("day",expected.toString()) else d,rolling,ink)
    }
    val campaignMode=d.optBoolean("campaignMode")
    if(cart){
        view.setTextViewText(R.id.title,if(campaignMode)"Корзина · Ozon из рекламы" else "В корзину по дням")
        view.plot(d,false,cartColor)
    }
    if(combined){
        view.setTextViewText(R.id.cartLabel,if(campaignMode)"Корзина · WB + реклама Ozon" else "Добавили в корзину")
        view.plot(d,false,accent,ordersGraph,"orderBars")
        view.plot(d,false,cartColor,cartGraph)
    }
    val action=when {
        buyouts->"workshop.buyouts"
        finance->"workshop.finance"
        cart||combined->"workshop.week"
        created->"workshop.today"
        ad->"workshop.ads"
        else->"workshop.sales"
    }
    val intent=Intent(c,MainActivity::class.java).setAction(action)
    view.setOnClickPendingIntent(R.id.card,PendingIntent.getActivity(c,index,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    view.setOnClickPendingIntent(R.id.refresh,refreshAction(c,widgetTypes[index],widgetId))
    return view
}
open class Dashboard:AppWidgetProvider(){
    private fun refresh(c:Context,widget:Int){
        val app=c.applicationContext as Workshop
        val manual=widget!=0
        val scope=widgetScope(widgetTypes.indexOf(javaClass))
        val fast=manual && priorityWidget(scope)
        val clicked=SystemClock.elapsedRealtime()
        val space=app.keys.space
        val direct=if(fast && app.keys.ready)ReportRun(scope=scope,priorityRead=true) else null
        val work=OneTimeWorkRequestBuilder<ReportWorker>()
            .setInputData(workDataOf("manual" to manual,"initial" to !manual,"scope" to scope,"clicked" to clicked,
                "account" to app.keys.space,"widget" to widget)).build()
        if(manual){
            if(AppWidgetManager.getInstance(c).getAppWidgetInfo(widget)?.provider!=ComponentName(c,javaClass))return
            val timeout=if(fast)BUYOUT_TIMEOUT_MS else TimeUnit.MINUTES.toMillis(7)
            val token=work.id.toString()
            if(!beginFeedback(app,widget,token,timeout,direct))return
            if(direct!=null){
                // A push/history job may occupy every WorkManager thread. Start
                // immediately on the receiver's main thread and let the durable
                // job below join this read, even when it starts after completion.
                val offline=c.getSystemService(android.net.ConnectivityManager::class.java).activeNetwork==null
                if(offline){
                    direct.finish(1)
                    endFeedback(app,widget,token,"Нет сети")
                }else{
                    val result=goAsync()
                    Thread {
                        fun remaining()=widgetRemaining(clicked,SystemClock.elapsedRealtime())
                        // Do not hold a broadcast open for the full network budget.
                        try{direct.done.await(minOf(6000L,remaining()),TimeUnit.MILLISECONDS)}
                        finally{result?.finish()}
                        val done=direct.done.await(remaining(),TimeUnit.MILLISECONDS)
                        Handler(Looper.getMainLooper()).post {
                            if(!done)app.engine?.forget(direct,true)
                            if(app.keys.space==space && WidgetFeedback.direct(widget,token)===direct)
                                endFeedback(app,widget,token,if(done)"" else "Таймаут")
                        }
                    }.start()
                    if(app.keys.space==space)app.reports().sync(direct) else direct.finish(0)
                }
            }
        }else app.refreshWidgets()
        val key=if(manual)"manual-$widget" else "initial-$scope"
        // A timed-out job must not swallow a new click with a different token.
        val policy=if(fast)ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP
        WorkManager.getInstance(c).enqueueUniqueWork(key+"-"+app.keys.space,policy,work)
    }
    override fun onEnabled(c:Context){(c.applicationContext as Workshop).schedule()}
    override fun onDisabled(c:Context){if(!c.hasWidgets())WorkManager.getInstance(c).cancelUniqueWork("reports")}
    override fun onUpdate(c:Context,m:AppWidgetManager,ids:IntArray){refresh(c,0)}
    override fun onDeleted(c:Context,ids:IntArray){ids.forEach{WidgetFeedback.remove(it)}}
    override fun onReceive(c:Context,i:Intent){
        if(i.action!="workshop.refresh")return super.onReceive(c,i)
        val id=i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,0)
        if(id!=0)refresh(c,id) else (c.applicationContext as Workshop).refreshWidgets()
    }
}
class Advertising:Dashboard()
class Sales:Dashboard()
class Wildberries:Dashboard()
class Ozon:Dashboard()
class Trend:Dashboard()
class WbTrend:Dashboard()
class OzonTrend:Dashboard()
class Rolling:Dashboard()
class WbRolling:Dashboard()
class OzonRolling:Dashboard()

class TodayOrders:Dashboard()
class CartTrend:Dashboard()
class CombinedTrend:Dashboard()
class OzonPromotion:Dashboard()
class TodayFinance:Dashboard()
class BuyoutTrend:Dashboard()
