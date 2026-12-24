package ru.tpskym.workshop

import android.annotation.SuppressLint
import android.content.Context
import android.content.MutableContextWrapper
import android.graphics.Bitmap
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.AtomicFile
import android.util.Base64
import android.view.ViewGroup
import android.webkit.*
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

private const val origin="https://appassets.androidplatform.net/"
private val pool=Executors.newFixedThreadPool(5)
private val notices=Executors.newFixedThreadPool(3)
private val routes=mapOf(
    "marketplace-api.wildberries.ru" to setOf("/api/v3/orders","/api/v3/orders/status"),
    "statistics-api.wildberries.ru" to setOf("/api/v1/supplier/orders","/api/v1/supplier/sales"),
    "content-api.wildberries.ru" to setOf("/content/v2/get/cards/list"),
    "finance-api.wildberries.ru" to setOf("/api/finance/v1/sales-reports/list"),
    "discounts-prices-api.wildberries.ru" to setOf("/api/v2/list/goods/filter"),
    "seller-analytics-api.wildberries.ru" to setOf("/api/analytics/v3/sales-funnel/products","/api/analytics/v3/sales-funnel/products/history"),
    "api-seller.ozon.ru" to setOf("/v1/seller/info","/v4/posting/fbs/list","/v3/posting/fbs/get","/v3/posting/fbo/list","/v2/posting/fbo/get",
        "/v1/analytics/product-queries/details","/v1/analytics/data","/v1/finance/accrual/by-day","/v1/finance/accrual/types",
        "/v1/analytics/stocks","/v5/product/info/prices","/v3/product/list","/v3/product/info/list","/v4/product/info/stocks","/v1/roles"),
    "api-performance.ozon.ru" to setOf("/api/client/token","/api/client/campaign","/api/client/statistics",
        "/api/client/statistics/products/sku","/api/client/statistics/report")
)
private val reportPath=Regex("/api/client/statistics/[a-fA-F0-9-]{36}")

@SuppressLint("SetJavaScriptEnabled")
internal class Engine(private val app:Workshop,private val keys:Keys) {
    private val handler=Handler(Looper.getMainLooper())
    private val wrapper=MutableContextWrapper(app)
    private val dataDir=File(app.noBackupFilesDir,keys.space).apply{mkdirs()}
    private val state=AtomicFile(File(dataDir,"reports.json"))
    private val active=ConcurrentHashMap<Int,HttpURLConnection>()
    private val web=WebView(wrapper)
    private var running:HistoryRun?=null
    private var ready=false
    private var dailyPending=false
    private var monthPending=0
    private val pendingCosts=mutableListOf<()->Unit>()
    private var dark=false
    private var queuedCatalogue=false
    private var queuedTest=false
    @Volatile private var closed=false
    @Volatile private var bearer=""
    private val deliveries=java.util.concurrent.ConcurrentLinkedQueue<java.util.concurrent.Future<*>>()
    private val waiters=mutableListOf<ReportRun>()
    @Volatile private var activeScope:String?=null
    @Volatile private var scopedLaunch=false
    private fun eval(code:String){if(!closed) web.evaluateJavascript(code,null)}
    private fun post(fn:()->Unit){handler.post { if(!closed) fn() }}
    init {
        web.settings.apply{
            javaScriptEnabled=true
            allowFileAccess=false
            allowContentAccess=false
            domStorageEnabled=true
            mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
        }
        web.webViewClient=object:WebViewClient(){
            override fun shouldOverrideUrlLoading(v:WebView,r:WebResourceRequest)=true
            override fun shouldInterceptRequest(v:WebView,r:WebResourceRequest):WebResourceResponse? {
                val url=r.url
                val path=url.path?.removePrefix("/").orEmpty()
                if(url.toString()==origin+path && path in setOf("index.html","reports.js","reports.css")){
                    val type=when(path){"index.html"->"text/html";"reports.js"->"text/javascript";else->"text/css"}
                    return WebResourceResponse(type,"UTF-8",app.assets.open(path))
                }
                val host=url.host.orEmpty()
                if(!r.isForMainFrame && url.scheme=="https" && listOf("ozone.ru","wb.ru","wbbasket.ru","wbstatic.net","wildberries.ru").any{host.endsWith("."+it)})return null
                return WebResourceResponse("text/plain","utf-8",ByteArrayInputStream(byteArrayOf()))
            }
            override fun onPageFinished(v:WebView,url:String){
                if(url!=origin+"index.html" || closed)return
                ready=true
                theme(dark)
                show(app.tab,app.salesDetail?:app.report,dailyPending,monthPending)
                pendingCosts.toList().forEach{it()}
                pendingCosts.clear()
                running?.let { startHistory(it) }
                if(queuedCatalogue) catalogue()
                if(queuedTest)testNotice()
                if(waiters.isNotEmpty()) startSync()
            }
        }
        web.addJavascriptInterface(Bridge(),"Android")
        web.loadUrl(origin+"index.html")
    }
    fun attach(ctx:Context):WebView {
        (web.parent as? ViewGroup)?.removeView(web)
        wrapper.baseContext=ctx
        return web
    }
    fun detach(ctx:Context){if(wrapper.baseContext===ctx) wrapper.baseContext=app}
    fun close(){
        running?.finish(0)
        running=null
        closed=true
        pendingCosts.clear()
        waiters.forEach{it.finish(0)}
        waiters.clear()
        active.values.forEach{it.disconnect()}
        (web.parent as? ViewGroup)?.removeView(web)
        web.removeJavascriptInterface("Android")
        web.destroy()
    }
    fun motion(){
        val off=!android.animation.ValueAnimator.areAnimatorsEnabled()
        if(ready)eval("document.documentElement.classList.toggle('motion-off',$off)")
    }
    fun theme(value:Boolean){
        dark=value
        if(ready)eval("document.documentElement.classList.toggle('dark',$value)")
        motion()
    }
    fun dismissProductPicker(onAbsent:()->Unit){
        if(!ready || closed){onAbsent();return}
        web.evaluateJavascript("""(()=>{const picker=document.querySelector('dialog.product-sheet[open]');
            if(!picker)return false;picker.close();return true})()"""){ result ->
            if(!closed && result!="true")onAbsent()
        }
    }
    fun show(tab:Int,report:String,openDaily:Boolean=false,month:Int=0){
        monthPending=if(!ready)month else 0
        dailyPending=!ready && openDaily
        if(ready && tab!=2)eval("window.mobile.show("+tab+","+JSONObject.quote(report)+","+openDaily+","+month+")")
    }
    fun costList(text:String?=null,apply:Boolean=false,done:(Int,Long)->Unit){
        if(!ready && !closed && !apply){pendingCosts.add{costList(text,false,done)};return}
        if(!ready || closed){done(-2,0);return}
        val arg=if(text==null)"null" else JSONObject.quote(text)
        web.evaluateJavascript("window.mobile.costList("+arg+","+apply+")"){result->
            if(!closed){
                val data=runCatching{org.json.JSONArray(result)}.getOrNull()
                done(data?.optInt(0,-2)?:-2,data?.optLong(1)?:0)
            }
        }
    }
    fun testNotice(){
        queuedTest=!ready
        if(ready)eval("window.mobile.testNotice()")
    }
    fun catalogue(){if(ready)eval("window.mobile.catalogue()") else queuedCatalogue=true}
    private fun startSync(){
        if(activeScope!=null||waiters.isEmpty())return
        val scope=waiters.first().scope
        activeScope=scope
        val diagnostic=waiters.any{it.scope==scope&&it.diagnostic}
        eval("window.mobile.sync(true,$diagnostic,"+JSONObject.quote(scope)+")")
    }
    fun sync(run:ReportRun){
        // Only identical requests can share completion and the order-check result.
        run.orderResult=waiters.firstOrNull{it.scope==run.scope}?.orderResult
        waiters.add(run)
        if(!ready)scopedLaunch=waiters.first().scope.isNotEmpty()
        else startSync()
    }
    fun forget(run:ReportRun,timedOut:Boolean=false){
        if(!waiters.remove(run)||!timedOut||waiters.isNotEmpty()||running!=null)return
        // Discard both the native activeScope and the pending JS Promise. Keep
        // foreground forms, history jobs and other clients intact.
        if(app.engine===this && MainActivity.visible==null && web.parent==null){
            close()
            app.engine=null
        }
    }

    private fun startHistory(task:HistoryRun) {
        eval("window.mobile.historyStep("+JSONObject.quote(task.id)+")")
    }
    fun history(task:HistoryRun) {
        if(running!=null){task.finish(-1);return}
        running=task
        if(ready)startHistory(task)
    }
    fun stopHistory(task:HistoryRun) {
        if(running!==task)return
        running=null
        eval("window.mobile.interruptHistory("+JSONObject.quote(task.id)+")")
    }
    fun pauseHistory(id:String){
        if(ready)eval("window.mobile.pauseHistory("+JSONObject.quote(id)+")")
    }
    fun resumeOrders(){if(ready)eval("window.mobile.resumeOrders()")}
    fun refreshHistoryNotice(){
        if(ready)eval("window.mobile.refreshHistoryNotice()")
    }
    fun scrollToHistory(){
        if(ready)eval("document.querySelector('.history-job')?.scrollIntoView()")
    }
    private inner class Bridge {
        @JavascriptInterface fun historyStopped(id:String)=HistoryNotice.stopped(app,keys.space,id)
        @JavascriptInterface fun historyNotificationsEnabled()=HistoryNotice.enabled(app)
        @JavascriptInterface fun historyNotice(id:String,kind:String,done:Int,total:Int,detail:String,ask:Boolean){post{
            HistoryNotice.update(app,keys.space,id,kind,done,total,detail.take(240),ask)
        }}
        @JavascriptInterface fun historySettings(){post{
            MainActivity.visible?.startActivity(android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,app.packageName))
        }}
        @JavascriptInterface fun cancelHistory(){
            if(!closed)androidx.work.WorkManager.getInstance(app).cancelUniqueWork("history-"+keys.space)
        }
        @JavascriptInterface fun scheduleHistory(restart:Boolean) {
            if(!closed)app.historyWork(keys.space,if(restart) androidx.work.ExistingWorkPolicy.REPLACE else androidx.work.ExistingWorkPolicy.KEEP)
        }
        @JavascriptInterface fun historyDone(id:String,seconds:Int){post{
            running?.takeIf{it.id==id}?.let{running=null;it.finish(seconds.toLong())}
        }}

        @JavascriptInterface fun config()=keys.publicConfig().toString()
        @JavascriptInterface fun read()=if(state.baseFile.exists()) state.readFully().toString(Charsets.UTF_8) else "{}"
        @JavascriptInterface fun save(json:String):Boolean {
            if(closed)return false
            return runCatching { state.replace(json.toByteArray());true }.getOrDefault(false)
        }
        @JavascriptInterface fun scopedRefresh()=scopedLaunch
        @JavascriptInterface fun snapshot(value:String){
            if(!closed) runCatching { saveSnapshot(app,keys.space,value,!activeScope.isNullOrEmpty()||(!ready&&scopedLaunch)) }
        }
        @JavascriptInterface fun buyoutWidgets()=!closed && android.appwidget.AppWidgetManager.getInstance(app)
            .getAppWidgetIds(android.content.ComponentName(app,BuyoutTrend::class.java)).isNotEmpty()
        @JavascriptInterface fun financeWidgets()=!closed && app.hasFinanceWidgets()
        @JavascriptInterface fun cartWidgets()=!closed && app.hasCartWidgets()
        @JavascriptInterface fun inboxPage(before:Long,filter:String):String?=if(closed)null else runCatching{app.inbox.page(keys.space,before,filter)}.getOrNull()
        @JavascriptInterface fun unreadCount():Long =
            if(closed || keys.space!=app.keys.space)0L else runCatching{app.inbox.unread(keys.space)}.getOrDefault(-1L)
        @JavascriptInterface fun markAllRead():Boolean {
            if(closed || keys.space!=app.keys.space)return false
            if(runCatching{app.inbox.markAllRead(keys.space)}.isFailure)return false
            // Only dismiss order alerts that now have a read record in this account.
            runCatching {
                val manager=app.getSystemService(android.app.NotificationManager::class.java)
                for(alert in manager.activeNotifications){
                    val token=alert.tag?:continue
                    if(alert.id==91 && keys.space==app.keys.space && app.inbox.isRead(keys.space,token) &&
                        OrderNotice.belongsTo(app,keys.space,token,alert.notification))
                        manager.cancel(token,91)
                }
            }
            return true
        }
        @JavascriptInterface fun markNotice(token:String,read:Boolean):Boolean {
            if(closed||keys.space!=app.keys.space)return false
            return runCatching{
                val changed=app.inbox.mark(keys.space,token,read)
                if(changed&&read)app.getSystemService(android.app.NotificationManager::class.java).cancel(token,91)
                changed
            }.getOrDefault(false)
        }
        @JavascriptInterface fun copySku(value:String):Boolean {
            if(closed || MainActivity.visible==null || value.isBlank() || value.length>512)return false
            return runCatching {
                val clip=android.content.ClipData.newPlainText("Артикул",value)
                app.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(clip)
                true
            }.getOrDefault(false)
        }
        @JavascriptInterface fun savedOrder(token:String):String?=if(closed)null else runCatching{app.inbox.find(keys.space,token)}.getOrNull()
        @JavascriptInterface fun openOrder(token:String){post{app.openOrder(token)}}
        @JavascriptInterface fun orders(){post{app.navigate(0,"orders")}}
        @JavascriptInterface fun allSales(){post{app.navigate(0)}}
        @JavascriptInterface fun financeHistory(){post{app.navigate(1,"finance")}}
        @JavascriptInterface fun settings(){post{app.navigate(2)}}
        @JavascriptInterface fun orderEpoch()=if(closed)0L else OrderNotice.epoch(app,OrderNotice.channel)
        @JavascriptInterface fun buyoutEpoch()=if(closed)0L else OrderNotice.epoch(app,OrderNotice.purchases)
        @JavascriptInterface fun ordersEnabled()=orderEpoch()>0
        @JavascriptInterface fun inBackground()=MainActivity.visible==null
        @JavascriptInterface fun ordersOnly()=!app.hasWidgets()
        @JavascriptInterface fun orderCheck(completed:Int,total:Int,issues:String){
            if(closed||total<=0)return
            val result=when(completed){
                total->"Проверены все схемы ($total)"
                0->"Не удалось проверить заказы"
                else->"Проверено схем: $completed из $total"
            }
            val detail=if(issues.isBlank())result else result+"\n"+issues.take(200)
            OrderChecks.record(app,keys.space,detail)
            post{waiters.filter{it.scope.isEmpty()}.forEach{it.orderResult=detail}}
        }
        @JavascriptInterface fun testNotice(line:String){
            if(closed)return
            notices.execute{
                if(!closed)runCatching{
                    val sample=JSONObject().put("source","test").put("id","sample")
                        .put("lines",org.json.JSONArray().put(JSONObject(line)))
                    OrderNotice.show(app,keys.space,sample,true)
                }
            }
        }
        @JavascriptInterface fun noticeAck()=true
        @JavascriptInterface fun orderNotice(json:String){
            if(closed)return
            val order=JSONObject(json)
            val token=JSONObject.quote(order.getString("source")+":"+order.getString("id"))
            deliveries.removeIf{it.isDone}
            deliveries.add(notices.submit {
                val ok=!closed&&runCatching{OrderNotice.show(app,keys.space,order)}.getOrDefault(false)
                post{eval("window.mobile.delivered($token,$ok)")}
            })
        }
        @JavascriptInterface fun finished(started:Long,retrySeconds:Int,scope:String){
            val batch=deliveries.toList()
            post{
                // A foreground startup refresh may already have owned the WebView.
                val completed=waiters.filter{it.scope==scope}
                waiters.removeAll(completed.toSet())
                if(activeScope==scope){
                    activeScope=null
                    startSync()
                }
                if(scope.isEmpty())app.refreshWidgets()
                if(batch.isEmpty())completed.forEach{it.finish(retrySeconds)}
                else notices.execute{
                    for(task in batch)runCatching{task.get(10,java.util.concurrent.TimeUnit.SECONDS)}
                    deliveries.removeAll(batch.toSet())
                    completed.forEach{it.finish(retrySeconds)}
                }
            }
        }
        @JavascriptInterface fun orderPause(id:Int,ms:Int){
            handler.postDelayed({eval("window.answer($id,{})")},ms.coerceIn(1,5000).toLong())
        }
        @JavascriptInterface fun cancel(id:Int){active.remove(id)?.disconnect()}
        @JavascriptInterface fun request(id:Int,url:String,method:String,body:String){
            if(closed)return
            pool.execute {
                val result=try{call(id,url,method,body)}catch(e:Exception){JSONObject().put("failed",true).put("timeout",e is java.net.SocketTimeoutException)}
                finally{active.remove(id)?.disconnect()}
                post{eval("window.answer("+id+","+result.toString()+")")}
            }
        }
    }

    private fun call(id:Int,address:String,method:String,payload:String):JSONObject {
        val url=URL(address)
        val ads=url.host=="api-performance.ozon.ru"
        require(!closed && url.protocol=="https" && url.userInfo==null && url.port==-1 && method in setOf("GET","POST"))
        require(routes[url.host]?.contains(url.path)==true || ads && reportPath.matches(url.path))
        val conn=url.openConnection() as HttpURLConnection
        active[id]=conn
        conn.instanceFollowRedirects=false
        conn.connectTimeout=12000
        conn.readTimeout=35000
        conn.requestMethod=method
        conn.setRequestProperty("Content-Type","application/json")
        val token=ads&&url.path=="/api/client/token"
        when {
            token->require(keys.adsId.isNotBlank())
            ads->conn.setRequestProperty("Authorization","Bearer "+bearer)
            url.host.endsWith(".wildberries.ru")->conn.setRequestProperty("Authorization",keys.wb)
            else->{conn.setRequestProperty("Client-Id",keys.client);conn.setRequestProperty("Api-Key",keys.ozon)}
        }
        if(method=="POST"){
            conn.doOutput=true
            val data=if(token) JSONObject().put("client_id",keys.adsId).put("client_secret",keys.adsSecret)
                .put("grant_type","client_credentials").toString() else payload
            conn.outputStream.use{it.write(data.toByteArray())}
        }
        val status=conn.responseCode
        val raw=(if(status>=400)conn.errorStream else conn.inputStream)?.use{input->
            val out=java.io.ByteArrayOutputStream()
            val block=ByteArray(16384)
            while(true){
                val n=input.read(block)
                if(n<0)break
                require(out.size()+n<=32*1024*1024)
                out.write(block,0,n)
            }
            out.toByteArray()
        }?:byteArrayOf()
        val text=when{
            token && status in 200..299 -> {
                bearer=JSONObject(String(raw)).getString("access_token")
                """{"access_token":"native-session"}"""
            }
            token -> "{}"
            ads&&url.path.endsWith("/report")->Base64.encodeToString(raw,Base64.NO_WRAP)
            else -> String(raw,Charsets.UTF_8)
        }
        val safe=if(status>=400)listOf(keys.wb,keys.ozon,keys.adsSecret,bearer).filter{it.isNotBlank()}
            .fold(text){s,k->s.replace(k,"***")} else text
        return JSONObject().put("status",status).put("body",safe)
            .put("retry",conn.getHeaderField("X-Ratelimit-Retry")?:conn.getHeaderField("Retry-After")?:"")
    }
}
