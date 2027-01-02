package ru.tpskym.workshop

import android.app.*
import android.content.Intent
import org.json.JSONArray
import android.os.Bundle
import java.net.*
import java.io.*
import java.time.Instant
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/** Isolated emulator-only smoke test. Never import or write production credentials. */
class NoticeCheck: Instrumentation() {
    private var updateScroll=false
    private var releaseMode:String?=null
    private var promotionEntry=false
    private var campaignsOnly=false
    private var funnelOnly=false
    private var statusPreview=false
    private var liveOnly=false
    private var orderTimes=false
    private var exceptionsMode:String?=null
    private var orderCards=false
    private var navigationOnly=false
    private var iconsOnly=false
    private var dailyWidgetMode:String?=null
    private var workerOnly=false
    private var financeOnly=false
    private var filesOnly=false
    private var updatesOnly=false
    private var updatesBlocked=false
    override fun onCreate(arguments:Bundle?){
        updateScroll=arguments?.getString("mode")=="updateScroll"
        releaseMode=arguments?.getString("mode")?.takeIf{it=="release"||it=="releaseBlocked"}
        statusPreview=arguments?.getString("mode")=="server"
        funnelOnly=arguments?.getString("mode")=="funnel"
        promotionEntry=arguments?.getString("mode")=="promotionEntry"
        campaignsOnly=arguments?.getString("mode")=="campaigns"
        exceptionsMode=arguments?.getString("mode")?.takeIf{it=="exceptions" || it=="exceptionsBlocked"}
        orderCards=arguments?.getString("mode")=="orderCards" || exceptionsMode!=null
        orderTimes=arguments?.getString("mode")=="orderTimes"
        liveOnly=orderTimes||campaignsOnly||funnelOnly||statusPreview||arguments?.getString("mode")=="live"
        navigationOnly=arguments?.getString("mode")=="navigation"
        iconsOnly=arguments?.getString("mode")=="icons"
        dailyWidgetMode=arguments?.getString("mode")?.takeIf{it.matches(Regex("(orders|buyouts)(Offline|Slow|Push|Busy)"))}
        workerOnly=arguments?.getString("mode")=="worker"
        financeOnly=arguments?.getString("mode")=="finance"
        filesOnly=arguments?.getString("mode")=="files"
        updatesBlocked=arguments?.getString("mode")=="updatesBlocked"
        updatesOnly=updatesBlocked||arguments?.getString("mode")=="updates"
        super.onCreate(arguments)
        start()
    }
    private fun fixture(keys:Keys,day:java.time.LocalDate,now:Long,orders:JSONArray=JSONArray(),quantity:Int=2):Pair<String,String>{
        val parts=JSONObject()
        fun add(name:String,rows:JSONArray=JSONArray()){
            parts.put(name,JSONObject().put("at",if(orderTimes)orderTime(name,now) else now).put("from",day.minusDays(6).toString())
                .put("to",day.toString()).put("rows",rows))
        }
        val wbOrders=JSONArray("""[{"id":39,"article":"demo","createdAt":"${day}T00:00:00+03:00","price":33700,"currencyCode":643}]""")
        val wbStatuses=JSONArray("""[{"id":39,"supplierStatus":"new","wbStatus":"waiting"}]""")
        if(dailyWidgetMode?.startsWith("orders")==true){
            // Distinct order IDs, not the unit count of one purchase.
            repeat(quantity-1){offset->
                wbOrders.put(JSONObject(wbOrders.getJSONObject(0).toString()).put("id",40+offset))
                wbStatuses.put(JSONObject(wbStatuses.getJSONObject(0).toString()).put("id",40+offset))
            }
        }
        if(orderCards){
            wbOrders.getJSONObject(0).put("rid","test-rid").put("regionName","Нижегородская область")
            wbOrders.put(JSONObject("""{"id":40,"article":"demo-unknown","createdAt":"${day}T00:00:00+03:00",
                "rid":"another-rid","warehouseName":"Тестовый склад","price":29900,"currencyCode":643}"""))
            wbStatuses.put(JSONObject("""{"id":40,"supplierStatus":"new","wbStatus":"waiting"}"""))
            wbOrders.put(JSONObject(wbOrders.getJSONObject(0).toString()).put("id",41)
                .put("article","test-wb-cancel").put("rid","test-wb-cancel-rid"))
            wbStatuses.put(JSONObject("""{"id":41,"supplierStatus":"cancel","wbStatus":"canceled"}"""))
        }
        add("wbOrders",wbOrders)
        add("wbStatuses",wbStatuses)
        add("wbReportOrders")
        add("wbReportSales")
        add("ozon-fbs",orders)
        add("ozon-fbo")
        val days=JSONArray()
        repeat(7){ offset->
            val sales=if(offset==0)JSONArray("""[{"article":"demo-1","posting":"fixture","quantity":$quantity,"paid":20000,"sellerAmount":20000}]""") else JSONArray()
            days.put(JSONObject().put("date",day.minusDays(offset.toLong()).toString()).put("updatedAt",Instant.ofEpochMilli(now).toString())
                .put("buyouts",sales).put("refunds",JSONArray()).put("items",JSONArray()).put("rows",JSONArray()))
        }
        add("ozonDays",days)
        val source=JSONObject().put("version",1).put("today",day.toString()).put("from",day.minusDays(6).toString())
            .put("at",now).put("parts",parts)
        source.put("server",JSONObject().put("at",now).put("wb",now-21*60000).put("ozon",now)
            .put("recovery",JSONObject().put("from",day.minusDays(if(statusPreview)60L else 3L).toString()).put("to",day.minusDays(1).toString())
                .put("total",if(statusPreview)60 else 3).put("done",if(statusPreview)42 else 2)
                .put("complete",false).put("truncated",statusPreview)))
        return sealedDocument(keys,source)
    }

    private fun sealedDocument(keys:Keys,source:JSONObject,name:String?=null):Pair<String,String>{
        val bytes=ByteArrayOutputStream()
        java.util.zip.ZipOutputStream(bytes).use{
            it.putNextEntry(java.util.zip.ZipEntry("data"))
            it.write(source.toString().toByteArray())
            it.closeEntry()
        }
        val secret=liveKeyFor(keys)
        fun sha(text:String)=java.security.MessageDigest.getInstance("SHA-256").digest(text.toByteArray())
        val id=sha(if(name==null)"read:"+secret else "prepared:$secret:$name").joinToString(""){"%02x".format(it)}
        val cipher=javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(javax.crypto.Cipher.ENCRYPT_MODE,javax.crypto.spec.SecretKeySpec(sha("box:"+secret),"AES"))
        cipher.updateAAD(id.toByteArray())
        val payload=android.util.Base64.encodeToString(cipher.iv+cipher.doFinal(bytes.toByteArray()),android.util.Base64.NO_WRAP)
        val response="""{"fields":{"box":{"stringValue":"$payload"}}}"""
        return id to response
    }
    private fun checkPromotionEntry(app:Workshop) {
        check(app.packageName.endsWith(".debug"))
        val now=System.currentTimeMillis()
        val day=java.time.LocalDate.now(java.time.ZoneId.of("Europe/Moscow"))
        val keys=Keys(client=now.toString(),ozon="test-only")
        val dir=File(app.noBackupFilesDir,keys.space).apply{mkdirs()}
        val file=File(dir,"reports.json")
        val campaign="""{"id":"45","title":"Тестовая кампания","advObjectType":"SKU","paymentType":"CPC"}"""
        val (liveId,liveBody)=fixture(keys,day,now)
        file.writeText("""{"alertsSince":$now,"catalogueStamp":$now,
            "products":[{"id":"test","sku":"demo","name":"Тестовый товар","ozonSku":"333"}],
            "orderSnapshots":[{"source":"ozon-fbs","from":"$day","to":"$day","updatedAt":"${Instant.now()}","rows":[]}],
            "ozonPromotion":{"products":[{"id":"test","notes":[],"rows":[],
            "performance":{"client":"${keys.client}","from":"$day","to":"$day","campaigns":[$campaign],
            "rows":[{"day":"$day","campaignId":"45","views":321,"clicks":13,"orders":1,"cart":2,"expense":3}]}}]}}""")
        fun prepared(name:String,data:String,slot:String=name)=
            sealedDocument(keys,JSONObject("""{"v":1,"name":"$name","at":$now,"data":$data}"""),slot)
        val catalog=prepared("catalog-ozon-info","""{"rows":[{"offer_id":"demo","sku":333}]}""")
        val index=prepared("analytics-index","""{"account":"demo","campaigns":[$campaign]}""")
        val report=prepared("analytics-ads-${day.toString().take(7)}","""{"$day":{"account":"demo","byCampaign":{"45":[{
            "campaignId":"45","date":"$day","sku":"333","clicks":19,"orders":2,"views":681,"expense":25,
            "sales":250,"totalSales":250,"toCart":8,"modelOrders":0}]}}}""",
            "analytics-ads-slot-${(day.year*12+day.monthValue)%25}")
        val reads=java.util.concurrent.atomic.AtomicInteger()
        val invalid=java.util.concurrent.atomic.AtomicBoolean()
        val gate=java.util.concurrent.CountDownLatch(1)
        URL.setURLStreamHandlerFactory{protocol->
            if(protocol!="https")null else object:URLStreamHandler(){
                override fun openConnection(url:URL):URLConnection=object:HttpURLConnection(url){
                    override fun connect(){}
                    override fun disconnect(){}
                    override fun usingProxy()=false
                    override fun getResponseCode():Int{
                        if(url.toString()=="https://api.github.com/repos/$repo/releases?per_page=100&page=1")return 200
                        if(url.path.endsWith(liveId)&&liveReadAllowed(url.toString(),requestMethod,""))return 200
                        reads.incrementAndGet()
                        if(!liveReadAllowed(url.toString(),requestMethod,"")||
                            !(url.path.endsWith(index.first)||url.path.endsWith(report.first)||url.path.endsWith(catalog.first))||
                            listOf("Api-Key","Client-Id","Authorization").any{getRequestProperty(it)!=null}){
                            invalid.set(true)
                            return 403
                        }
                        return if(gate.await(10,TimeUnit.SECONDS))200 else 504
                    }
                    override fun getInputStream()=when{
                        url.host=="api.github.com"->"[]"
                        url.path.endsWith(liveId)->liveBody
                        url.path.endsWith(catalog.first)->catalog.second
                        url.path.endsWith(index.first)->index.second
                        else->report.second
                    }.byteInputStream()
                }
            }
        }
        runOnMainSync{app.keys=keys}
        startActivitySync(Intent(app,MainActivity::class.java).setAction("workshop.ads").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Thread.sleep(800)
        runOnMainSync{app.navigate(1,"promotion",openDaily=true)}
        val web=Engine::class.java.getDeclaredField("web").apply{isAccessible=true}.get(app.engine) as android.webkit.WebView
        fun js(code:String):String{
            val result=java.util.concurrent.CompletableFuture<String>()
            runOnMainSync{web.evaluateJavascript(code){result.complete(it)}}
            return result.get(4,TimeUnit.SECONDS)
        }
        fun capture(name:String){
            Thread.sleep(250)
            val shot=checkNotNull(uiAutomation.takeScreenshot())
            File(app.cacheDir,"$name.png").outputStream().use{out->shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)}
            shot.recycle()
        }
        val panel="document.querySelector('[data-analytics-report-panel=promotion]')"
        val load="document.querySelector('[data-load-performance]')"
        fun shown(value:Int):Boolean{
            repeat(50){
                if(js("!!$load && $load.offsetWidth>0 && !$load.disabled && $panel.innerText.includes('$value')")=="true")return true
                Thread.sleep(100)
            }
            return false
        }
        try{
            check(shown(321)){"Saved promotion data not ready, requests="+reads.get()}
            js("$load.scrollIntoView({block:'start'})")
            capture("promotionSaved")
            check(reads.get()==0){"Automatic read on first promotion open, requests="+reads.get()}
            runOnMainSync{app.navigate(0,"orders")}
            Thread.sleep(350)
            runOnMainSync{app.navigate(1,"promotion",openDaily=true)}
            Thread.sleep(750)
            check(shown(321)&&reads.get()==0){"Automatic read on promotion open, requests="+reads.get()}
            js("""(()=>{
                const form=document.querySelector('[data-promotion-filters]')
                const from=form.elements.from
                from.value='$day';form.elements.to.value='$day';from.dispatchEvent(new Event('input',{bubbles:true}))
                $load.click()
            })()""")
            Thread.sleep(900)
            check(reads.get()==2 && !invalid.get() && js("$load.disabled")=="true"){"Expected pending index and catalogue Firebase GETs, reads="+reads.get()}
            capture("promotionWaiting")
        }finally{gate.countDown()}
        val updated=shown(681)
        if(!updated)capture("promotionUpdated")
        check(updated&&reads.get()==3&&!invalid.get()){
            "Manual refresh failed, reads="+reads.get()+", blocked="+invalid.get()+", status="+
                js("document.querySelector('[data-promotion-status]').innerText.slice(0,200)")
        }
        check(file.readText().contains("\"views\":681")){"Fresh views not saved"}
        js("$load.scrollIntoView({block:'start'})")
        capture("promotionUpdated")
    }
    private fun checkCampaigns(app:Workshop,js:(String)->String,capture:(String)->Unit){
        // Synthetic Ozon comparison, no network requests.
        check(js("""(()=>{
            const panel=document.querySelector('[data-analytics-report-panel=promotion]')
            const root=document.createElement('div')
            root.id='demo-comparison'
            panel.prepend(root)
            const metrics=['Показы','Клики','CTR','Добавили в корзину','Расход с НДС','Средняя цена клика',
                'Заказы из рекламы','Продажи из рекламы','Заказы других вариантов','Продажи других вариантов',
                'Заказано на сумму','Цена добавления в корзину','Цена заказа','Продажи с вариантами',
                'ДРР','ДРР по продажам товара','Общий ДРР']
            const days=Array.from({length:14},(_,i)=>'2026-12-'+(10+i))
            const map=new Map(days.map((date,i)=>[date,{totals:{cart:[2,7,9,10,15,12,8,2,4,null,0,9,16,5][i]}}]))
            const cells=n=>days.map((date,i)=>'<td>'+(n+i)+'</td>').join('')+'<td title="Сумма по дням">'+(14*n+91)+'</td>'
            const rows=metrics.map((label,j)=>'<tbody><tr><th scope="rowgroup" rowspan="2">'+label+
                '</th><th scope="row">Подставки</th>'+cells(j+4)+'</tr><tr><th scope="row">Брелоки</th>'+cells(j+8)+'</tr></tbody>').join('')
            const dates=days.map(day=>'<th><time datetime="'+day+'">'+day+'</time></th>').join('')
            const markup=window.promotionCart(days[13],map)+'<div id="promotion-view-panel-campaigns"><table data-promotion-table="campaigns"><thead><tr><th></th><th></th>'+dates+'<th>Итого</th></tr></thead>'+rows+'</table></div>'
            window.promotionCards(root,markup)
            window.scrollTo(0,0)
            const bars=[...root.querySelectorAll('.cart-rows .promotion-cart-day')]
            const peak=bars[1].querySelector('.cart-column').getBoundingClientRect()
            const links=[...root.querySelectorAll('[data-campaign-day]')]
            return links.length===14&&links.every((b,i)=>b.dataset.campaignDay===days[13-i])&&
                !root.innerText.includes('Итого')&&!root.querySelector('[data-campaign-metric]')&&
                bars.length===14&&root.scrollWidth<=root.clientWidth+1&&
                bars.every((bar,i)=>bar.querySelector('time').dateTime===days[13-i]&&(!i||bar.offsetTop>bars[i-1].offsetTop))&&
                peak.width>peak.height&&Math.abs(peak.width-bars[1].querySelector('.promotion-cart-track').clientWidth)<1
        })()""")=="true"){"campaign index"}
        Thread.sleep(350)
        capture("comparison")
        js("""window.dayButton=document.querySelector('#demo-comparison [data-campaign-day="2026-12-23"]')
            dayButton.scrollIntoView({block:'center'})""")
        Thread.sleep(400)
        capture("campaignDays")
        check(js("window.beforeCampaign=scrollY; beforeCampaign>0")=="true"){"campaign list scroll"}
        fun back(system:Boolean){
            if(system)sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
            else js("document.querySelector('dialog.campaign-detail[open] [data-campaign-back]').click()")
            Thread.sleep(650)
        }
        for(system in listOf(true,false)){
            js("dayButton.click()")
            Thread.sleep(350)
            check(js("""(()=>{
                const d=document.querySelector('dialog.campaign-detail[open]')
                if(d.querySelectorAll('[data-campaign-metric]').length!==17||d.scrollWidth>d.clientWidth+1||
                    d.querySelector('[data-date=total]')||d.innerText.includes('Итого'))return false
                d.scrollTop=d.scrollHeight
                window.metricScroll=d.scrollTop
                // Tall devices can show the full menu. The dedicated short-screen test must scroll.
                return metricScroll>0||(!$campaignsOnly&&d.clientHeight===d.scrollHeight)
            })()""")=="true"){"campaign metrics"}
            Thread.sleep(350)
            if(system)capture("campaignMetrics")
            js("""document.querySelector('dialog.campaign-detail [data-campaign-metric="Общий ДРР"]').click()""")
            Thread.sleep(350)
            check(js("""(()=>{
                const d=document.querySelector('dialog.campaign-detail[open]')
                const rows=[...d.querySelectorAll('.metric-date[data-date="2026-12-23"] .report-value')]
                return d.scrollWidth<=d.clientWidth+1&&!d.innerText.includes('Итого')&&
                    d.querySelectorAll('.metric-date').length===1&&rows.length===2&&
                    rows.map(r=>r.querySelector('span').textContent).join(',')==='Подставки,Брелоки'&&
                    rows.map(r=>r.querySelector('b').textContent).join(',')==='33,37'
            })()""")=="true"){"campaign split"}
            if(system)capture("campaignSplit")
            back(system)
            check(app.tab==1&&js("""(()=>{
                const d=document.querySelector('dialog.campaign-detail[open]')
                return d?.querySelectorAll('[data-campaign-metric]').length===17&&
                    Math.abs(metricScroll-d.scrollTop)<2&&document.activeElement.dataset.campaignMetric==='Общий ДРР'
            })()""")=="true"){"campaign metric return, system=$system"}
            if(system)capture("campaignMetricBack")
            back(system)
            check(app.tab==1&&js("""!document.querySelector('dialog.campaign-detail[open]')&&Math.abs(scrollY-beforeCampaign)<2&&
                document.activeElement===dayButton""")=="true"){"campaign day return, system=$system"}
            if(system)capture("campaignBack")
        }
    }

    private fun checkReport(app:Workshop,web:android.webkit.WebView){
        fun js(code:String):String {
            val value=java.util.concurrent.CompletableFuture<String>()
            runOnMainSync{web.evaluateJavascript(code){value.complete(it)}}
            return value.get(4,TimeUnit.SECONDS)
        }
        fun capture(name:String){
            waitForIdleSync()
            val shot=checkNotNull(uiAutomation.takeScreenshot())
            File(app.cacheDir,"$name.png").outputStream().use{out->shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)}
            shot.recycle()
        }
        startActivitySync(Intent(app,MainActivity::class.java).setAction("workshop.sales").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        Thread.sleep(800)
        runOnMainSync{app.navigate(1,if(campaignsOnly)"promotion" else "funnel")}
        Thread.sleep(800)
        if(campaignsOnly){
            checkCampaigns(app,::js,::capture)
            return
        }
        js("document.querySelector('[data-funnel-view=days]').click()")
        Thread.sleep(500)
        check(js("""(()=>{
            const root=document.querySelector('[data-funnel-results]')
            root.parentElement.querySelector('.analytics-status').textContent=''
            const metrics=['Показы','Клики','Переходы в карточку','Добавили в корзину','Заказали, шт.','Заказали на сумму',
                'Выкупили, шт.','Выкупили на сумму','Отменили, шт.','Средняя цена продажи','Конверсия из корзины в заказ',
                'Среднее количество переходов на один заказ','Доля выкупов','Возвраты','Доля заказов',
                'CTR','Конверсия в корзину','Добавили в избранное','Сумма отмен','Количество заказов в день','Стоимость перехода']
            const cells=n=>metrics.map((_,i)=>'<td>'+(i===2?'—':i===3?'0':i===5?'1 234 567,89 ₽':n+i)+'</td>').join('')
            const rows=Array.from({length:20},(_,i)=>'<tr><th scope="row">'+String(i+1).padStart(2,'0')+'.12.2026</th>'+cells(i+1)+'</tr>').join('')
            root.hidden=false
            root.innerHTML='<h2>Воронка WB по дням</h2><div class="analytics-cluster-results"><table class="analytics-cluster-table daily-funnel-table">'+
                '<thead><tr><th scope="col">Дата</th>'+metrics.map(m=>'<th scope="col">'+m+'</th>').join('')+'</tr></thead>'+
                '<tbody>'+rows+'</tbody><tfoot><tr><th scope="row">Итого за период</th>'+cells(200)+'</tr></tfoot></table></div>'
            return true
        })()""")=="true"){"funnel fixture"}
        Thread.sleep(300)
        check(js("""(()=>{
            const root=document.querySelector('[data-funnel-results]')
            const groups=[...root.querySelectorAll('details.funnel-group')]
            if(groups.length!==4||groups.some(g=>g.open))return false
            root.querySelector('[data-funnel-expand]').click()
            if(!groups.every(g=>g.open))return false
            window.funnelOpener=groups[1].querySelectorAll('[data-funnel-open]')[3]
            funnelOpener.scrollIntoView({block:'center'})
            return funnelOpener.offsetHeight>=48 && root.scrollWidth<=root.clientWidth+1
        })()""")=="true"){"funnel groups"}
        Thread.sleep(450)
        capture("funnelList")
        check(js("window.funnelY=scrollY; funnelY>0")=="true"){"funnel scroll"}
        for(system in listOf(true,false)){
            js("funnelOpener.click()")
            Thread.sleep(400)
            check(js("""(()=>{
                const d=document.querySelector('dialog.funnel-detail[open]')
                return !!d&&d.scrollWidth<=d.clientWidth+1&&d.scrollHeight>d.clientHeight&&
                    d.innerText.includes('Средняя цена продажи')&&d.innerText.includes('—')
            })()""")=="true"){"funnel detail"}
            if(system){
                capture("funnelDetail")
                js("document.querySelector('dialog.funnel-detail').scrollTop=450")
                sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
            }else js("document.querySelector('[data-funnel-back]').click()")
            Thread.sleep(650)
            check(app.tab==1&&js("""!document.querySelector('dialog.funnel-detail[open]')&&
                document.activeElement===funnelOpener&&Math.abs(scrollY-funnelY)<2&&
                document.querySelectorAll('details.funnel-group[open]').length===4""")=="true"){"funnel return, system=$system"}
            if(system)capture("funnelBack")
        }
        check(js("document.querySelector('[data-funnel-collapse]').click(); !document.querySelector('details.funnel-group[open]')")=="true"){"funnel collapse"}
        js("document.querySelector('[data-funnel-results]').scrollIntoView()")
        Thread.sleep(300)
        capture("funnelCollapsed")
    }

    private fun checkOrderCards(app:Workshop){
        check(app.packageName.endsWith(".debug"))
        startActivitySync(Intent(app,MainActivity::class.java).setAction("workshop.sales").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        runOnMainSync{app.navigate(0,"orders")}
        Thread.sleep(800)
        val web=Engine::class.java.getDeclaredField("web").apply{isAccessible=true}.get(app.engine) as android.webkit.WebView
        fun js(code:String):String{
            val result=java.util.concurrent.CompletableFuture<String>()
            runOnMainSync{web.evaluateJavascript(code){result.complete(it)}}
            return result.get(4,TimeUnit.SECONDS)
        }
        fun capture(name:String){
            Thread.sleep(400)
            val shot=checkNotNull(uiAutomation.takeScreenshot())
            File(app.cacheDir,"$name.png").outputStream().use{out->shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)}
            shot.recycle()
        }
        val row="document.querySelector('#orders-table [data-open-order=\"ozon-fbs:fixture\"]').closest('tr')"
        val other=row.replace(":fixture",":existing")
        js("document.querySelector('#orders-attention').scrollIntoView({block:'start'})")
        capture("orderViews")
        check(js("""(()=>{
            const table=document.querySelector('#orders-table')
            const ids=[...table.querySelectorAll('[data-open-order]')].map(v=>v.dataset.openOrder).filter(id=>id.startsWith('ozon-')).sort()
            return !document.querySelector('[data-order-view]') &&
              !table.querySelector('.order-outcome,.sale-outcome,[data-kind=exceptions]') &&
              !table.innerText.includes('Возвраты и отмены') && table.innerText.includes('Отменён') &&
              ids.join(',')==='ozon-fbs:cancel,ozon-fbs:existing,ozon-fbs:fixture,ozon-fbs:refund'
        })()""")=="true"){"Ordinary status groups and all positions must remain in Orders without exception filters"}
        val wb="document.querySelector('#orders-table [data-open-order=\"wb-fbs:39\"]').closest('tr')"
        val wbMissing=wb.replace(":39",":40")
        for((market,name) in listOf("wb" to "Wildberries","ozon" to "Ozon")){
            val heading="document.querySelector('#orders-table [data-market=$market] .stock-platform-heading')"
            js("$heading.scrollIntoView({block:'start'})")
            capture("market-"+market)
            check(js("""(()=>{
                const head=$heading
                const card=head.querySelector('th')
                const box=card.getBoundingClientRect()
                return head.innerText.includes('$name') && box.height>0 && box.left>=-1 &&
                    box.right<=innerWidth+1 && card.scrollWidth<=card.clientWidth+1
            })()""")=="true"){"Missing or clipped platform heading for $market"}
        }
        js("$wbMissing.scrollIntoView({block:'start'})")
        capture("missingWB")
        fun destination(card:String,text:String){
            check(js("""(()=>{
                const row=$card
                const badges=row.querySelectorAll('.order-destination,.order-destination-missing')
                const item=badges[0]
                if(badges.length!==1||item.innerText.trim()!=='$text'||
                  item.classList.contains('order-destination-missing')!==String('$text').endsWith('нет данных'))return false
                const bounds=item.getBoundingClientRect()
                if(row.closest('#orders-table')){
                    const price=row.querySelector('.order-topline b').getBoundingClientRect()
                    const product=row.querySelector('.table-product-with-photo').getBoundingClientRect()
                    if(bounds.top<price.bottom-1||bounds.bottom>product.top+1)return false
                }
                return bounds.width>0 && bounds.right<=innerWidth+1 && item.scrollWidth<=item.clientWidth+1
            })()""")=="true"){"Missing, duplicate, misplaced or clipped destination in $card"}
        }
        destination(row,"Кластер · Москва, МО и Дальние регионы")
        destination(wb,"Регион · Нижегородская область")
        destination(other,"Кластер · нет данных")
        destination(wbMissing,"Регион · нет данных")
        js("$wb.scrollIntoView({block:'start'})")
        capture("orderWB")
        js("[...document.querySelectorAll('#orders-table [data-market=ozon] .order-status-group')].find(v=>v.innerText.includes('Ожидает сборки')).scrollIntoView({block:'start'})")
        capture("orderCards")
        check(js("""(()=>{
            const first=$row, second=$other
            const top=first.querySelector('.order-topline')
            if(!top.querySelector('.order-scheme').innerText.includes('FBS')||!top.innerText.includes('2 шт.'))return false
            if(!top.querySelector('b').innerText.includes('249')||!top.querySelector('b').innerText.includes('/ шт.'))return false
            const groups=[...document.querySelectorAll('#orders-table [data-market=ozon] .order-status-group')].filter(v=>v.innerText.includes('Ожидает сборки'))
            if(groups.length!==1||groups[0].getBoundingClientRect().width<1)return false
            const label=groups[0].querySelector('.order-group-label')
            if(!label||label.scrollWidth>label.clientWidth+1||!label.innerText.includes('Заказов 2'))return false
            return [first,second].every(r=>!r.querySelector('td.stock-number,.order-state,.order-state-label,.order-api-status,.order-event-cell') &&
              !r.innerText.includes('Ожидает сборки') &&
              [...r.querySelectorAll('td')].every(e=>e.innerText.trim()!=='—') &&
              [...r.querySelectorAll('.order-topline,.stock-sku')].every(e=>
                e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().right<=innerWidth+1))
        })()""")=="true"){"Compact layout, unit price, grouping or overflow"}
        js("$row.querySelector('[data-open-order]').click()")
        Thread.sleep(800)
        destination("document.querySelector('.order-pages .order-view')","Кластер · Москва, МО и Дальние регионы")
        val technical="document.querySelector('.order-pages .order-view details.order-technical')"
        check(js("!!$technical && !$technical.open")=="true"){"Missing collapsed technical information"}
        js("$technical.querySelector('summary').click();$technical.scrollIntoView({block:'center'})")
        capture("orderExpanded")
        check(js("""(()=>{
            const s=$technical
            return s.open && s.innerText.includes("awaiting_packaging") &&
              document.querySelector('.order-pages .order-view .order-event-cell').innerText.includes("Отгрузка")
        })()""")=="true"){"Missing technical status or shipment date"}
        js("$technical.querySelector('summary').click()")
        check(js("!$technical.open")=="true")
        runOnMainSync{app.navigate(3)}
        Thread.sleep(800)
        val ledger="document.querySelector('.day-ledger')"
        val dayCard="$ledger.querySelector('[data-copy-sku=\"demo-1\"]').closest('.day-card')"
        val wbCard="$ledger.querySelector('[data-copy-sku=\"demo\"]').closest('.day-card')"
        destination(dayCard,"Кластер · Москва, МО и Дальние регионы")
        destination(wbCard,"Регион · Нижегородская область")
        destination("$ledger.querySelector('[data-copy-sku^=demo_long_product]').closest('.day-card')","Кластер · нет данных")
        destination("$ledger.querySelector('[data-copy-sku=demo-unknown]').closest('.day-card')","Регион · нет данных")
        js("$dayCard.scrollIntoView({block:'start'})")
        capture("destinationOrder")
        val tabs="$ledger.querySelectorAll('.day-switch button')"
        val dayInput="$ledger.querySelector('[type=date]')"
        val selectedDay=js("$dayInput.value")
        check(js("""(()=>{
            const options=[...$tabs]
            return options.map(t=>t.innerText.trim()).join('|')==='Заказы|Выкупы|Возвраты и отмены' &&
              options.every(b=>{
                const r=b.getBoundingClientRect()
                return r.left>=-1&&r.right<=innerWidth+1&&r.width>=47.9&&r.height>=47.9&&b.scrollWidth<=b.clientWidth+1
              })
        })()""")=="true"){"Missing or clipped tabs in Details"}
        js("$tabs[2].click();$ledger.scrollIntoView({block:'start'})")
        capture("orderExceptions")
        fun outcomes(){
            check(js("""(()=>{
                const panel=$ledger
                const data=[...panel.querySelectorAll('.day-list .day-card')].map(c=>{
                    const badge=c.querySelector('.sale-outcome')
                    if(!badge||badge.getBoundingClientRect().right>innerWidth+1||badge.scrollWidth>badge.clientWidth+1)return 'invalid'
                    return [c.querySelector('[data-copy-sku]').dataset.copySku,badge.dataset.outcome,badge.innerText.trim()].join(':')
                }).sort()
                return panel.querySelectorAll('.day-switch [aria-pressed=true]').length===1 &&
                  $tabs[2].getAttribute('aria-pressed')==='true' && $dayInput.value===$selectedDay &&
                  [...panel.querySelectorAll('.day-market')].map(m=>m.dataset.market).join(',')==='wb,ozon' &&
                  data.join(',')==='test-cancel:cancel:Отмена,test-refund:return:Возврат,test-wb-cancel:cancel:Отмена' &&
                  panel.querySelectorAll('.sale-outcome').length===3
            })()""")=="true"){"Incorrect day, groups or labels in Details"}
        }
        outcomes()
        js("$ledger.querySelector('.day-market[data-market=ozon]').scrollIntoView({block:'start'})")
        capture("orderExceptionsOzon")
        val market="$ledger.querySelector('select')"
        val search="$ledger.querySelector('[type=search]')"
        js("$market.value='ozon';$market.dispatchEvent(new Event('change'));$search.value='test-refund';$search.dispatchEvent(new Event('input'))")
        check(js("$ledger.querySelectorAll('.day-card').length===1&&!!$ledger.querySelector('.sale-outcome[data-outcome=return]')")=="true")
        js("$ledger.querySelector('.day-card').click()")
        check(js("$ledger.querySelector('.day-list details[open]').innerText.includes('refund')")=="true")
        js("$ledger.querySelector('.day-step button').click()")
        check(js("$dayInput.value!==$selectedDay&&!$ledger.querySelector('.day-card')")=="true")
        js("$ledger.querySelector('.day-step button:last-child').click()")
        check(js("$dayInput.value===$selectedDay&&$market.value==='ozon'&&$search.value==='test-refund'&&$ledger.querySelectorAll('.day-card').length===1")=="true")
        js("$search.value='';$search.dispatchEvent(new Event('input'))")
        check(js("$ledger.querySelectorAll('.day-card').length===2&&!$ledger.querySelector('.day-market[data-market=wb]')")=="true")
        js("$market.value='all';$market.dispatchEvent(new Event('change'))")
        outcomes()
        js("$tabs[0].click()")
        check(js("!$ledger.querySelector('.sale-outcome')&&!!$dayCard")=="true")

        js("$ledger.querySelector('.day-switch button:nth-child(2)').click()")
        js("$ledger.querySelector('.day-load').click()")
        for(attempt in 1..60){
            if(js("!$ledger.querySelector('.day-load').disabled")=="true")break
            Thread.sleep(100)
        }
        destination(dayCard,"Кластер · Москва, МО и Дальние регионы")
        js("$dayCard.scrollIntoView({block:'center'})")
        capture("destinationSale")
    }

    // Keep an 18-second gap across a minute boundary, independent of the test clock.
    private fun orderTime(name:String,now:Long):Long{
        val fbw=(now/60000-1)*60000+5000
        return when(name){
            "wbReportOrders"->fbw
            "wbReportSales"->fbw-18000
            "ozon-fbs"->now-180000
            "ozon-fbo"->now-240000
            else->now
        }
    }

    private fun checkOrderTimes(app:Workshop,now:Long,day:java.time.LocalDate) {
        startActivitySync(Intent(app,MainActivity::class.java).setAction("workshop.sales").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        runOnMainSync{app.navigate(0,"orders")}
        Thread.sleep(800)
        val web=Engine::class.java.getDeclaredField("web").apply{isAccessible=true}.get(app.engine) as android.webkit.WebView
        fun js(code:String):String{
            val result=java.util.concurrent.CompletableFuture<String>()
            runOnMainSync{web.evaluateJavascript(code){result.complete(it)}}
            return result.get(4,TimeUnit.SECONDS)
        }
        val status="document.querySelector('#orders-progress')"
        val button="document.querySelector('#orders-refresh')"
        val zone=java.time.ZoneId.of("Europe/Moscow")
        val fmt=java.time.format.DateTimeFormatter.ofPattern("HH:mm").withZone(zone)
        repeat(2){
            check(js("$button.disabled")=="false")
            js("document.querySelector('#orders-from').value='${day.minusDays(6)}'; $button.click()")
            val deadline=android.os.SystemClock.elapsedRealtime()+15000
            do{Thread.sleep(150)}while(js("$button.disabled")=="true"&&android.os.SystemClock.elapsedRealtime()<deadline)
            val text=js("$status.textContent")
            check(js("$status.dataset.feed==='ready' && !$button.disabled")=="true"){
                "Order status not ready: "+text.take(350)
            }
            check(!text.contains("более свежие данные")&&!text.contains("более новые данные")&&text.contains("МСК"))
            val saved=JSONObject(File(File(app.noBackupFilesDir,app.keys.space),"reports.json").readText())
                .getJSONArray("orderSnapshots")
            val fbw=(0 until saved.length()).map{saved.getJSONObject(it)}.single{it.optString("source")=="wb-fbw"}
            val times=fbw.getJSONObject("sourceTimes")
            check(times.getLong("wbReportOrders")==orderTime("wbReportOrders",now))
            check(times.getLong("wbReportSales")==orderTime("wbReportSales",now))
            check(Instant.parse(fbw.getString("updatedAt")).toEpochMilli()==times.getLong("wbReportOrders"))
            for((name,label) in listOf("wbOrders" to "WB FBS","wbReportOrders" to "FBW","wbReportSales" to "Выкупы",
                "ozon-fbs" to "Ozon FBS","ozon-fbo" to "FBO")){
                val time=fmt.format(Instant.ofEpochMilli(orderTime(name,now)))
                check(Regex(Regex.escape(label)+"[^·]*"+time).containsMatchIn(text)){"Incorrect $name time: "+text.take(350)}
            }
        }
        js("$status.scrollIntoView({block:'center'})")
        Thread.sleep(500)
        check(js("$status.scrollWidth<=$status.clientWidth+1 && $status.offsetHeight>0")=="true"){"Order status overflow"}
        val shot=checkNotNull(uiAutomation.takeScreenshot())
        File(app.cacheDir,"orderTimes.png").outputStream().use{out->shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)}
        shot.recycle()
    }

    // Synthetic, account-scoped server state expands after the initial layout.
    private fun checkUpdateScroll(app:Workshop) {
        check(app.packageName.endsWith(".debug"))
        val now=System.currentTimeMillis()
        val keys=Keys(wb="fixture-$now",client="17",ozon="example")
        val today=java.time.LocalDate.now(java.time.ZoneId.of("Europe/Moscow"))
        val denied=java.util.concurrent.atomic.AtomicBoolean()
        URL.setURLStreamHandlerFactory{protocol->
            if(protocol!="https")null else object:URLStreamHandler(){
                override fun openConnection(url:URL):URLConnection=object:HttpURLConnection(url){
                    override fun connect(){}
                    override fun disconnect(){}
                    override fun usingProxy()=false
                    override fun getResponseCode():Int{
                        if(url.toString()=="https://api.github.com/repos/$repo/releases?per_page=100&page=1")return 200
                        if(!liveReadAllowed(url.toString(),requestMethod,""))denied.set(true)
                        return 404
                    }
                    override fun getInputStream()="[]".byteInputStream()
                }
            }
        }
        fun tap()=Intent(app,MainActivity::class.java).setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            .putExtra("androidVersion","1.5.1")
        fun capture(name:String,vararg required:String){
            Thread.sleep(800)
            val bounds=mutableMapOf<String,android.graphics.Rect>()
            fun walk(node:android.view.accessibility.AccessibilityNodeInfo){
                if(node.isVisibleToUser && node.text!=null){
                    val rect=android.graphics.Rect()
                    node.getBoundsInScreen(rect)
                    if(!rect.isEmpty)bounds[node.text.toString()]=rect
                }
                for(i in 0 until node.childCount)node.getChild(i)?.let(::walk)
            }
            val until=android.os.SystemClock.elapsedRealtime()+3500
            do {
                Thread.sleep(150)
                bounds.clear()
                uiAutomation.rootInActiveWindow?.let(::walk)
            }while(required.any{it !in bounds} && android.os.SystemClock.elapsedRealtime()<until)
            val shot=checkNotNull(uiAutomation.takeScreenshot())
            File(app.cacheDir,"$name.png").outputStream().use{out->shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)}
            shot.recycle()
            for(text in required)check(bounds.containsKey(text)){"$name missing $text"}
            if(required.contains("Обновление")){
                check(bounds.getValue("Обновление").bottom<bounds.getValue("Проверить обновления").top)
                check(bounds.getValue("Проверить обновления").bottom<bounds.getValue("Открыть выпуски на GitHub").top)
            }
        }
        val update=arrayOf("Обновление","Установлена версия "+BuildConfig.VERSION_NAME,
            "Проверить обновления","Открыть выпуски на GitHub")
        runOnMainSync{app.keys=keys;app.tab=0}
        startActivitySync(tap())
        capture("updateCold",*update)
        val server=JSONObject().put("at",now).put("wb",now-1000).put("ozon",now)
            .put("recovery",JSONObject().put("done",42).put("total",60).put("from",today.minusDays(60).toString())
                .put("to",today.minusDays(1).toString()).put("complete",false).put("truncated",true))
        saveSnapshot(app,keys.space,JSONObject().put("server",server).toString(),scoped=true)
        Thread.sleep(5400)
        capture("updateExpanded",*update)
        val display=app.resources.displayMetrics
        repeat(5){
            val x=display.widthPixels/2
            val command="input swipe $x ${display.heightPixels/4} $x ${display.heightPixels*3/4} 240"
            android.os.ParcelFileDescriptor.AutoCloseInputStream(uiAutomation.executeShellCommand(command)).use{it.readBytes()}
            Thread.sleep(300)
        }
        capture("updateScrolled","Сервер Mac","Восстановление · 42 из 60 дн.")
        app.startActivity(tap())
        capture("updateRepeat",*update)
        runOnMainSync{app.navigate(0)}
        capture("updateSales","Продажи")
        app.startActivity(tap())
        capture("updateWarm",*update)
        runOnMainSync{app.navigate(0)}
        Thread.sleep(500)
        runOnMainSync{app.navigate(2)}
        capture("updateOrdinary","Сервер Mac")
        check(!denied.get())
    }

    private fun checkRelease(app:Workshop,blocked:Boolean){
        check(app.packageName.endsWith(".debug"))
        // Instrumentation starts concurrently with Application.onCreate on a cold launch.
        waitForIdleSync()
        val manager=app.getSystemService(NotificationManager::class.java)
        val channel=checkNotNull(manager.getNotificationChannel("desktop_updates"))
        check(channel.name.toString()=="Обновления Мастерской")
        check(channel.id!=OrderNotice.channel&&channel.id!=OrderNotice.purchases)
        check(manager.areNotificationsEnabled()!=blocked)
        val space=app.keys.space
        val before=app.inbox.revision.value
        val config=JSONObject().put("space",space).put("sender","123456789")
        fun dispatch(edit:Bundle.()->Unit={}):Boolean{
            val bundle=Bundle().apply{
                putString("from","123456789")
                putString("gcm.n.e","1")
                putString("gcm.n.tag","android-update")
                putString("gcm.n.android_channel_id","desktop_updates")
                putString("gcm.n.title","ignored title")
                putString("gcm.n.body","ignored body")
                putString("androidVersion","1.5.1")
                edit()
            }
            return MacLink.dispatch(app,config,com.google.firebase.messaging.RemoteMessage(bundle))
        }
        fun notices()=manager.activeNotifications.filter{it.tag=="android-update"}
        manager.cancel("android-update",0)
        check(!dispatch{putString("from","987654321")})
        check(!dispatch{remove("from")})
        check(!dispatch{remove("androidVersion");putString("desktopVersion","0.2.592");putString("gcm.n.tag","desktop-update")})
        check(!dispatch{putString("desktopVersion","0.2.592")})
        check(!dispatch{putString("androidVersion","1.5.0-beta")})
        check(!dispatch{putString("androidVersion",BuildConfig.VERSION_NAME)})
        check(!dispatch{putString("androidVersion","1.0.0")})
        check(!dispatch{putString("url","https://example.invalid/")})
        check(!dispatch{putString("box","test")})
        check(!dispatch{putString("gcm.n.android_channel_id",OrderNotice.channel)})
        check(!dispatch{putString("gcm.n.tag","different")})
        check(!dispatch{remove("gcm.n.e")})
        config.put("space","other-account")
        check(!dispatch())
        config.put("space",space)
        Thread.sleep(200)
        check(notices().isEmpty())
        if(blocked){
            check(!dispatch())
            check(notices().isEmpty())
        }else{
            check(dispatch{putString("androidVersion","1.5.0")})
            Thread.sleep(400)
            check(notices().single().notification.extras.getCharSequence(Notification.EXTRA_TITLE).toString().endsWith("1.5.0"))
            check(dispatch())
            Thread.sleep(450)
            val item=notices().single()
            val notice=item.notification
            check(item.id==0&&notice.channelId=="desktop_updates"&&notice.smallIcon.resId==R.drawable.workshop)
            check(notice.extras.getCharSequence(Notification.EXTRA_TITLE).toString()=="Мастерская · Android 1.5.1")
            check(notice.extras.getCharSequence(Notification.EXTRA_TEXT).toString()==
                "Доступно обновление приложения. Нажмите, чтобы открыть Мастерскую и проверить версию.")
            check(notice.contentIntent!=null)
            val hits=java.util.concurrent.atomic.AtomicInteger()
            val denied=java.util.concurrent.atomic.AtomicBoolean()
            URL.setURLStreamHandlerFactory{protocol->
                if(protocol!="https")null else object:URLStreamHandler(){
                    override fun openConnection(url:URL):URLConnection=object:HttpURLConnection(url){
                        override fun connect(){}
                        override fun disconnect(){}
                        override fun usingProxy()=false
                        override fun getResponseCode():Int{
                            if(url.toString()!="https://api.github.com/repos/$repo/releases?per_page=100&page=1"){
                                denied.set(true)
                                return 403
                            }
                            hits.incrementAndGet()
                            return 200
                        }
                        override fun getInputStream()="[]".byteInputStream()
                    }
                }
            }
            fun checked(count:Int){
                val end=android.os.SystemClock.elapsedRealtime()+5000L
                while((hits.get()<count || Updates.active || app.tab!=2) && android.os.SystemClock.elapsedRealtime()<end)Thread.sleep(50)
                check(!denied.get()&&hits.get()==count&&app.tab==2){"Unexpected release check, hits=${hits.get()}, tab=${app.tab}"}
            }
            // Model a tap delivered by FCM to the launcher, including untrusted extras.
            runOnMainSync{app.keys=Keys();app.tab=0}
            startActivitySync(Intent(app,MainActivity::class.java).setAction(Intent.ACTION_MAIN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra("androidVersion","1.5.1")
                .putExtra("url","https://example.invalid/"))
            checked(1)
            runOnMainSync{app.tab=0}
            notice.contentIntent.send()
            checked(2)
            manager.cancel("android-update",0)
        }
        check(app.inbox.revision.value==before&&app.engine==null)
    }

    // Workshop15 only. The test runner grants widget binding to the debug app temporarily.
    private fun checkDailyWidget(app:Workshop,mode:String):String {
        val orders=mode.startsWith("orders")
        val providerClass=if(orders)Trend::class.java else BuyoutTrend::class.java
        val index=if(orders)4 else 17
        val field=if(orders)"all" else "buyouts"
        val subject=if(orders)"orders" else "buyouts"
        val offline=mode.endsWith("Offline")
        val push=mode.endsWith("Push")
        val busy=mode.endsWith("Busy")
        check(app.packageName.endsWith(".debug"))
        val cm=app.getSystemService(android.net.ConnectivityManager::class.java)
        val now=System.currentTimeMillis()
        val day=java.time.LocalDate.now(java.time.ZoneId.of("Europe/Moscow"))
        val keys=Keys(wb="fixture-$now",client="17",ozon="example")
        val (id,response)=fixture(keys,day,now)
        // The order ledger retains earlier IDs. A later report adds a new order.
        val beforeCount=if(orders)1 else 9
        val previousResponse=fixture(keys,day,now-60000,quantity=beforeCount).second
        val attempts=java.util.concurrent.atomic.AtomicInteger()
        val denied=java.util.concurrent.atomic.AtomicBoolean()
        val gate=java.util.concurrent.CountDownLatch(1)
        URL.setURLStreamHandlerFactory{protocol->
            if(protocol!="https")null else object:URLStreamHandler(){
                override fun openConnection(url:URL):URLConnection=object:HttpURLConnection(url){
                    override fun connect(){}
                    override fun disconnect(){}
                    override fun usingProxy()=false
                    override fun getResponseCode():Int{
                        if(!liveReadAllowed(url.toString(),requestMethod,"")||!url.path.endsWith(id)){
                            denied.set(true)
                            return 403
                        }
                        val attempt=attempts.incrementAndGet()
                        if((push&&attempt==1)||(mode.endsWith("Slow")&&attempt==2))gate.await(40,TimeUnit.SECONDS)
                        return 200
                    }
                    override fun getInputStream()=(if(!push&&!busy&&attempts.get()==1)previousResponse else response).byteInputStream()
                }
            }
        }
        fun waitFor(max:Long,description:String,test:()->Boolean){
            val until=android.os.SystemClock.elapsedRealtime()+max
            while(!test()){
                check(android.os.SystemClock.elapsedRealtime()<until){description}
                Thread.sleep(50)
            }
        }
        val host=android.appwidget.AppWidgetHost(app,1437)
        val manager=android.appwidget.AppWidgetManager.getInstance(app)
        val widget=host.allocateAppWidgetId()
        try{
            runOnMainSync{app.keys=Keys()}
            val provider=android.content.ComponentName(app,providerClass)
            // Bind triggers an initial refresh. Keep the empty account until that
            // specific job has finished, even on a heavily loaded emulator.
            val jobs=androidx.work.WorkManager.getInstance(app)
            val initialName="initial-"+widgetScope(index)+"-"+app.keys.space
            fun initial()=jobs.getWorkInfosForUniqueWork(initialName).get(2,TimeUnit.SECONDS)
            val before=initial().map{it.id}.toSet()
            check(manager.bindAppWidgetIdIfAllowed(widget,provider)){"Grant test host widget binding"}
            waitFor(10000,"Initial widget job did not finish"){
                initial().any{it.id !in before && it.state.isFinished}
            }
            check(attempts.get()==0){"Initial GETs="+attempts.get()}
            waitFor(5000,"Unexpected emulator connectivity (offline=$offline)"){(cm.activeNetwork==null)==offline}
            runOnMainSync{app.keys=keys}
            val file=File(app.noBackupFilesDir,"widget-${keys.space}.json")
            val previous=JSONObject().put("day",day.toString()).put("today",beforeCount).put("stamp",now-60000)
            saveSnapshot(app,keys.space,JSONObject().put(field,previous).toString())
            fun value()=JSONObject(file.readText()).getJSONObject(field).getInt("today")
            fun state()=WidgetFeedback.state(widget)
            val action=refreshAction(app,providerClass,widget)
            fun click():Long{
                val start=android.os.SystemClock.elapsedRealtime()
                action.send()
                waitFor(2500,"No refresh feedback"){state().loading}
                return start
            }
            if(push){
                val secret=ByteArray(32).also{java.security.SecureRandom().nextBytes(it)}
                val config=JSONObject().put("space",keys.space).put("key",android.util.Base64.encodeToString(secret,2))
                val cipher=javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(javax.crypto.Cipher.ENCRYPT_MODE,javax.crypto.spec.SecretKeySpec(secret,"AES"))
                val event=JSONObject("""{"source":"${if(orders)"wb-fbs" else "ozon-buyout"}","id":"widget-fixture","total":"200 ₽","orderedAt":"${Instant.now()}",
                    "lines":[{"sku":"demo-1","name":"Тестовый товар","quantity":2,"price":100,"currency":"RUB"}]}""")
                    .put("sent",System.currentTimeMillis())
                val packet=android.util.Base64.encodeToString(cipher.iv+cipher.doFinal(event.toString().toByteArray()),2)
                check(MacLink.receive(app,config,packet)){"Notification rejected"}
                waitFor(12000,"No live refresh after push"){attempts.get()==1}
                val started=click()
                val current=state().token
                action.send()
                Thread.sleep(1100)
                check(attempts.get()==1 && state().loading && state().token==current){"Push read was not shared: "+attempts.get()}
                gate.countDown()
                waitFor(6500,"Push refresh stuck"){!state().loading && value()==2}
                val elapsed=android.os.SystemClock.elapsedRealtime()-started
                check(state().problem.isEmpty()&&!denied.get()&&attempts.get()==1){"Push read · GETs=${attempts.get()} denied=${denied.get()} error=${state().problem}"}
                val again=click()
                check(state().token!=current)
                waitFor(4000,"Second tap stuck"){!state().loading}
                Thread.sleep(900)
                check(value()==2 && attempts.get()==2 && state().problem.isEmpty()&&!denied.get()){"Expected fresh GET after completed push: "+attempts.get()}
                return "encrypted push, concurrent taps, single Firebase GET, 2 $subject in ${elapsed}ms, fresh GET on next tap in ${android.os.SystemClock.elapsedRealtime()-again}ms"
            }
            if(busy){
                val pool=androidx.work.WorkManager.getInstance(app).configuration.executor
                val release=java.util.concurrent.CountDownLatch(1)
                val blocked=java.util.concurrent.atomic.AtomicInteger()
                val probe=java.util.concurrent.CountDownLatch(1)
                try{
                    repeat(8){pool.execute{blocked.incrementAndGet();release.await(15,TimeUnit.SECONDS)}}
                    pool.execute{probe.countDown()}
                    waitFor(2000,"Worker pool not started"){blocked.get()>=2}
                    val started=click()
                    val current=state().token
                    action.send()
                    fun diagnostics()="GETs=${attempts.get()}, blocked=${blocked.get()}, queued=${probe.count}, "+
                        "loading=${state().loading}, tokenChanged=${state().token!=current}, rejected=${denied.get()}, value=${value()}"
                    try{waitFor(8500,"Manual tap waited on Worker pool"){!state().loading}}
                    catch(failure:IllegalStateException){error("${failure.message}: ${diagnostics()}")}
                    val elapsed=android.os.SystemClock.elapsedRealtime()-started
                    check(probe.count==1L&&attempts.get()==1&&value()==2&&state().token==current&&!denied.get()){"Worker isolation failed: "+diagnostics()}
                    release.countDown()
                    check(probe.await(3,TimeUnit.SECONDS))
                    Thread.sleep(1800)
                    check(attempts.get()==1 && !state().loading && value()==2 && state().problem.isEmpty()&&!denied.get()){"Fallback repeated manual GET: "+diagnostics()}
                    return "Worker executor blocked, direct refresh in ${elapsed}ms, 2 $subject, fallback and duplicate suppressed, GETs=${attempts.get()}"
                }finally{release.countDown()}
            }
            if(!offline){
                click()
                waitFor(7000,"Initial GET stuck"){!state().loading}
                check(attempts.get()==1 && value()==beforeCount){"Initial GET failed"}
            }
            val start=click()
            val token=state().token
            action.send()
            if(!offline)waitFor(7000,"No Firebase GET"){attempts.get()==2}
            waitFor(if(offline)5000L else BUYOUT_TIMEOUT_MS+1800,"Spinner stuck"){!state().loading}
            val elapsed=android.os.SystemClock.elapsedRealtime()-start
            check(state().token==token && value()==beforeCount && !denied.get())
            val view=widgetView(app,index,JSONObject(file.readText()),widget).apply(app,android.widget.FrameLayout(app))
            check(view.findViewById<android.view.View>(R.id.loading).visibility!=android.view.View.VISIBLE)
            check(view.findViewById<android.view.View>(R.id.refresh).visibility==android.view.View.VISIBLE)
            val label=view.findViewById<android.widget.TextView>(R.id.fresh).text.toString()
            if(offline)check(label.startsWith("Нет сети · ") && label.contains(":")) else check(label.contains("таймаут",true)||label.contains("нет ответа")||label.contains("Нет связи")){"Missing error: $label"}
            if(offline){
                check(attempts.get()==0)
                return "offline, no requests, preserved cache, retry enabled, ${elapsed}ms"
            }
            check(attempts.get()==2 && elapsed<=BUYOUT_TIMEOUT_MS+2000)
            val retry=click()
            check(state().token!=token)
            waitFor(7000,"Retry stuck"){!state().loading}
            check(attempts.get()==3 && !denied.get() && value()==2){"Retry GET count ${attempts.get()}, value ${value()}"}
            gate.countDown()
            Thread.sleep(500)
            check(!state().loading && value()==2)
            return "manual $subject, stalled GET ${elapsed}ms, duplicate suppressed, cache retained, retry GET OK within ${android.os.SystemClock.elapsedRealtime()-retry}ms"
        }finally{
            gate.countDown()
            host.deleteHost()
        }
    }

    override fun onStart(){
        val result=Bundle()
        val ok=runCatching{
            val app=targetContext.applicationContext as Workshop
            dailyWidgetMode?.let{mode->
                result.putString("result","PASS "+checkDailyWidget(app,mode))
                return@runCatching
            }
            if(updateScroll){
                checkUpdateScroll(app)
                result.putString("result","PASS update block visible cold, delayed server recovery, drag, repeated tap, warm and ordinary navigation")
                return@runCatching
            }
            releaseMode?.let{mode->
                checkRelease(app,mode=="releaseBlocked")
                result.putString("result","PASS $mode channel, sender, account, mobile release only, order isolation, blocked=${mode=="releaseBlocked"}")
                return@runCatching
            }
            if(promotionEntry){
                checkPromotionEntry(app)
                result.putString("result","PASS cached promotion entry and re-entry without network, manual Firebase GET only, updated views saved")
                return@runCatching
            }
            if(liveOnly){
                check(app.packageName.endsWith(".debug"))
                val now=System.currentTimeMillis()
                val day=java.time.LocalDate.now(java.time.ZoneId.of("Europe/Moscow"))
                val keys=Keys(wb="fixture-$now",client="17",ozon="example")
                val (id,response)=fixture(keys,day,now)
                val name="analytics-index"
                val (adsId,adResponse)=sealedDocument(keys,JSONObject("""{"v":1,"name":"$name","at":$now,"data":{"account":"demo","campaigns":[{"id":"45"}]}}"""),name)
                val attempts=java.util.concurrent.atomic.AtomicInteger()
                val denied=java.util.concurrent.atomic.AtomicBoolean()
                URL.setURLStreamHandlerFactory{protocol->
                    if(protocol!="https")null else object:URLStreamHandler(){
                        override fun openConnection(url:URL):URLConnection=object:HttpURLConnection(url){
                            override fun connect(){}
                            override fun disconnect(){}
                            override fun usingProxy()=false
                            override fun getResponseCode():Int{
                                if(orderTimes&&url.toString()=="https://api.github.com/repos/$repo/releases?per_page=100&page=1")return 200
                                attempts.incrementAndGet()
                                if(!liveReadAllowed(url.toString(),requestMethod,"")||!(url.path.endsWith(id)||url.path.endsWith(adsId))||
                                    instanceFollowRedirects||useCaches||listOf("Api-Key","Client-Id","Authorization").any{getRequestProperty(it)!=null}){
                                    denied.set(true)
                                    return 403
                                }
                                return 200
                            }
                            override fun getInputStream()=when{
                                orderTimes&&url.host=="api.github.com"->"[]"
                                url.path.endsWith(adsId)->adResponse
                                else->response
                            }.byteInputStream()
                        }
                    }
                }
                repeat(2){
                    val task=ReportRun(scope=if(it==0)"live" else "sales")
                    runOnMainSync{app.keys=keys; app.reports().sync(task)}
                    check(task.done.await(25,TimeUnit.SECONDS)){"sync timeout"}
                }
                check(!denied.get()&&attempts.get()==1){"Unexpected network requests: "+attempts.get()}
                if(orderTimes){
                    checkOrderTimes(app,now,day)
                    check(!denied.get())
                    result.putString("result","PASS source clocks WB/Ozon, FBW 18s ahead of buyouts, repeat refresh and GET only")
                    return@runCatching
                }
                val saved=File(app.noBackupFilesDir,"widget-${keys.space}.json")
                val data=JSONObject(saved.readText())
                check(data.getJSONObject("wb").getInt("today")==1)
                check(data.getJSONObject("all").getBoolean("live"))
                check(data.getJSONObject("all").getLong("stamp")==now)
                val receipt=File(app.noBackupFilesDir,"live-widget-${keys.space}.json")
                receipt.writeText("""{"at":${now+1000},"$day":{"wb":{"orders":99}}}""")
                app.refreshWidgets()
                check(JSONObject(saved.readText()).getJSONObject("wb").getInt("today")==1)
                receipt.delete()
                val host=android.widget.FrameLayout(app)
                val view=widgetView(app,10,data).apply(app,host)
                check(view.findViewById<android.widget.TextView>(R.id.c1).text.toString()=="1")
                val progress=if(statusPreview)"догрузка 42/60" else "догрузка 2/3"
                check(view.findViewById<android.widget.TextView>(R.id.fresh).text.toString()=="Сервер · $progress")
                val buyouts=JSONObject().put("server",data.getJSONObject("server"))
                    .put("buyouts",JSONObject().put("day",day.toString()).put("stamp",now).put("days",7).put("live",true))
                val footer=widgetView(app,17,buyouts).apply(app,host).findViewById<android.widget.TextView>(R.id.fresh)
                check(footer.text.contains("сегодня предварительно")&&footer.text.contains(progress))
                check(app.serverSnapshot(keys.space)?.optLong("at")==now)
                check(app.serverSnapshot(Keys(client="18",ozon="demo").space)==null)
                val status=data.getJSONObject("server")
                check(serverWidget(status,"",now+21*60000)=="Сервер · задержка")
                check(serverWidget(status.put("offline",true),"",now+21*60000).startsWith("Нет связи"))
                check(keys.publicConfig().getString("adsId").isNotBlank())
                val web=java.util.concurrent.atomic.AtomicReference<android.webkit.WebView>()
                runOnMainSync{
                    web.set(app.reports().attach(app))
                    web.get().evaluateJavascript("""
                        localStorage.setItem('workshop-direct-v1','1');
                        Promise.all([window.adsRequest('token',{}),window.adsRequest('campaigns',{page:1})])
                            .then(([t,c])=>window.reportOk=t.access_token==='native-session'&&c.list[0].id==='45');
                    """,null)
                }
                val done=java.util.concurrent.atomic.AtomicBoolean()
                for(i in 1..40){
                    Thread.sleep(100)
                    runOnMainSync{web.get().evaluateJavascript("window.reportOk===true"){done.set(it=="true")}}
                    if(done.get())break
                }
                runOnMainSync{web.get().evaluateJavascript("localStorage.removeItem('workshop-direct-v1')",null)}
                check(done.get()&&!denied.get()&&attempts.get()==2){"Prepared analytics GET failed, requests "+attempts.get()}
                if(funnelOnly||campaignsOnly){
                    checkReport(app,web.get())
                    result.putString("result",if(campaignsOnly)"PASS campaigns, dates, metrics, two-level Back and scroll" else
                        "PASS collapsed groups, full screen, scroll, focus, Android and on-screen Back")
                    return@runCatching
                }
                if(statusPreview){
                    startActivitySync(Intent(app,MainActivity::class.java).setAction("workshop.settings").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    Thread.sleep(1500)
                    waitForIdleSync()
                    check(app.tab==2)
                    val shot=checkNotNull(uiAutomation.takeScreenshot())
                    File(app.cacheDir,"server.png").outputStream().use{out->shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)}
                    shot.recycle()
                }
                result.putString("result","PASS live and prepared ads GET only, no seller credentials, direct preference ignored, shared request, widgets")
                return@runCatching
            }
            if(iconsOnly){
                check(app.packageName.endsWith(".debug"))
                val space=app.keys.space
                OrderNotice.register(app)
                val order=JSONObject("""{"source":"test","id":"icons","lines":[{"name":"Подставка","sku":"TEST","quantity":1}]}""")
                check(OrderNotice.show(app,space,order,test=true))
                Updates.notify(app,"Проверка уведомлений об обновлении")
                HistoryNotice.update(app,space,"icons","finance",2,4,"Тестовая загрузка",false)
                val manager=app.getSystemService(NotificationManager::class.java)
                val ids=setOf(77,82,91)
                for(attempt in 1..30){
                    val notices=manager.activeNotifications.filter{it.id in ids}
                    if(notices.map{it.id}.toSet()==ids){
                        for(item in notices){
                            check(item.notification.smallIcon.resId==R.drawable.workshop)
                            check(item.notification.color==app.getColor(R.color.workshop_notification))
                        }
                        result.putString("icons","PASS order, update, history")
                        return@runCatching
                    }
                    Thread.sleep(100)
                }
                error("Missing test notifications")
            }
            if(financeOnly){
                val today=java.time.LocalDate.now(java.time.ZoneId.of("Europe/Moscow"))
                val data=JSONObject("""{"finance":{"wbCredit":10200,"wbHeld":1500,"ozonCredit":31700,"ozonHeld":15125,"cost":3747,"tax":1200,"taxRate":4,"net":20328}}""")
                val fields=listOf(R.id.c1,R.id.c2,R.id.c3,R.id.c4,R.id.c5,R.id.c6,R.id.c7)
                fun values(date:java.time.LocalDate):List<String>{
                    data.getJSONObject("finance").put("day",date.toString())
                    val view=widgetView(app,14,data).apply(app,android.widget.FrameLayout(app))
                    return fields.map{view.findViewById<android.widget.TextView>(it).text.toString()}
                }
                check(values(today.minusDays(1))==listOf("102 ₽","15 ₽","317 ₽","151,25 ₽","37,47 ₽","12 ₽","203,28 ₽"))
                check(values(today).all{it=="—"})
                check(values(today.minusDays(2)).all{it=="—"})
                data.getJSONObject("finance").put("net",JSONObject.NULL)
                check(values(today.minusDays(1)).last()=="—")
                data.getJSONObject("finance").put("net",21528).remove("taxRate")
                check(values(today.minusDays(1)).all{it=="—"})
                checkMonthViews(app)
                val host=android.widget.FrameLayout(app)
                val week=JSONObject().put("day",today.toString())
                    .put("bars",JSONArray("[0,1,null,3,4,5,6]")).put("today",6).put("days",7).put("rolling",JSONObject.NULL)
                data.put("buyouts",week)
                fun buyouts()=widgetView(app,17,data).apply(app,host)
                val chart=buyouts()
                fun android.view.View.value(id:Int)=findViewById<android.widget.TextView>(id).text.toString()
                check(chart.value(R.id.amount0)=="0"&&chart.value(R.id.amount2)=="—"&&chart.value(R.id.amount6)=="6")
                check(chart.value(R.id.c1)=="6"&&chart.value(R.id.c4)=="—")
                week.put("bars",JSONArray("[4,6,3,9,5,4,8]")).put("today",8).put("rank",2)
                    .put("avg",5.57).put("total",39).put("rolling",5.8)
                val completed=buyouts()
                check(fields.take(5).map{completed.value(it)}==listOf("8","2/7","5,57","39","5,8"))
                week.put("day",today.minusDays(1).toString())
                check(buyouts().value(R.id.amount6)=="—"&&buyouts().value(R.id.c1)=="—")
                fun spinning(index:Int,id:Int):Boolean{
                    val v=widgetView(app,index,data,id).apply(app,host)
                    val loading=v.findViewById<android.view.View>(R.id.loading).visibility==android.view.View.VISIBLE
                    check((v.findViewById<android.view.View>(R.id.refresh).visibility==android.view.View.VISIBLE)!=loading)
                    return loading
                }
                check(refreshAction(app,Sales::class.java,701)!=refreshAction(app,Sales::class.java,702))
                check(WidgetFeedback.begin(701,"first",1,1))
                for(i in 0..17)check(!spinning(i,702+i))
                check(spinning(1,701))
                check(WidgetFeedback.begin(750,"second",1,1))
                check(spinning(16,750))
                check(WidgetFeedback.finish(701,"first",""))
                check(!spinning(1,701)&&spinning(16,750))
                WidgetFeedback.reset()
                result.putString("isolated","PASS 18 providers and duplicate instances")
                result.putString("result","PASS 4% tax + net, yesterday + months, 31 days, partial pages, leap year, stale days and null net")
                return@runCatching
            }
            if(filesOnly){
                checkCostShare(app)
                result.putString("result","PASS cold and warm imports, repeated URI, cancel and confirm, invalid file error, ignored legacy SEND/VIEW and history, Firebase SEND and VIEW, isolated exports")
                return@runCatching
            }
            if(updatesOnly){
                checkUpdateRetry(app,updatesBlocked)
                result.putString("result","PASS progress, duplicate suppression, unknown size, cleanup after failure and success, fallback, cancellation, offline retry and corrupt APK, blocked=$updatesBlocked")
                return@runCatching
            }
            check(app.packageName.endsWith(".debug")&&OrderNotice.enabled(app))
            check(MainActivity.visible==null)
            val photo=app.resources.openRawResource(R.drawable.preview_combined).use{it.readBytes()}
            OrderNotice.clear(app)
            val today=java.time.LocalDate.now(java.time.ZoneId.of("Europe/Moscow"))
            val buyoutEpoch=OrderNotice.epoch(app,OrderNotice.purchases)
            check(buyoutEpoch>0)
            val startOfDay=today.atStartOfDay(java.time.ZoneId.of("Europe/Moscow")).toInstant()
            val now=maxOf(startOfDay,Instant.now().minusSeconds(10))
            val earlier=maxOf(startOfDay,now.minusSeconds(7200))
            val keys=Keys(client=System.currentTimeMillis().toString(),ozon="test-only",wb=if(orderCards)"test-wb" else "")
            val orders=JSONArray("""[
                {"source":"ozon-fbs","id":"one","orderId":"fixture","orderedAt":"$now","status":"Ожидает сборки","sku":"demo-1","name":"Тестовый товар","price":249,"quantity":2,"currency":"RUB"},
                {"source":"ozon-fbs","id":"two","orderId":"existing","orderedAt":"$earlier","status":"Ожидает сборки","sku":"demo_long_product_for_copy_check_10_20_blue","name":"Шаблон для профильной трубы 15 × 25 мм, набор","price":300,"quantity":1,"currency":"RUB"}
            ]""")
            if(orderCards){
                orders.getJSONObject(0).put("destination","Москва, МО и Дальние регионы").put("rawStatus","awaiting_packaging").put("shipmentAt",now.plusSeconds(5400).toString())
                orders.getJSONObject(1).put("rawStatus","awaiting_packaging")
                fun extra(id:String,status:String,raw:String){
                    orders.put(JSONObject(orders.getJSONObject(1).toString()).put("id",id).put("orderId",id)
                        .put("status",status).put("rawStatus",raw).put("sku","test-"+id).put("name","Образец"))
                }
                extra("refund","Отменён","cancelled")
                orders.getJSONObject(2).put("substatus","posting_returned_to_warehouse")
                extra("cancel","Отменён","cancelled")
            }
            val (documentId,response)=fixture(keys,today,System.currentTimeMillis(),orders)
            val reads=java.util.concurrent.atomic.AtomicInteger()
            val slowPhoto=java.util.concurrent.atomic.AtomicBoolean(true)
            URL.setURLStreamHandlerFactory{protocol->
                if(protocol!="https")null else object:URLStreamHandler(){
                    override fun openConnection(url:URL):URLConnection=object:HttpURLConnection(url){
                        override fun connect(){}
                        override fun disconnect(){}
                        override fun usingProxy()=false
                        private val payload=ByteArrayOutputStream()
                        override fun getOutputStream()=payload
                        override fun getResponseCode()=200
                        override fun getInputStream():InputStream {
                            val reply=when(url.path){
                                "/v1/projects/masterskaya-513511/databases/(default)/documents/live/$documentId"->{
                                    reads.incrementAndGet()
                                    response
                                }
                                "/test.jpg"->{
                                    if(slowPhoto.getAndSet(false))Thread.sleep(2300)
                                    return photo.inputStream()
                                }
                                else->error("unexpected request")
                            }
                            return reply.byteInputStream()
                        }
                    }
                }
            }
            val file=File(File(app.noBackupFilesDir,keys.space).apply{mkdirs()},"reports.json")
            val stamp=System.currentTimeMillis()
            file.writeText("""{"buyoutWatch":{"epoch":$buyoutEpoch,"days":{"ozon:$today":[]},"queue":[]},"catalogueStamp":$stamp,"alertsSince":${stamp-60000},"products":[{"sku":"demo-1","name":"Тестовый товар","imageUrl":"https://cdn1.ozone.ru/test.jpg"}]}""")
            val nm=app.getSystemService(NotificationManager::class.java)
            val run=ReportRun()
            runOnMainSync{app.keys=keys; app.reports().sync(run)}
            check(run.done.await(35,TimeUnit.SECONDS)){"sync timeout"}
            check(reads.get()==1){"Expected one initial Firebase read, saw ${reads.get()}"}
            check(nm.activeNotifications.none{it.id==91}){"local push"}
            if(orderCards && exceptionsMode==null){
                checkOrderCards(app)
                result.putString("result","PASS WB and Ozon headers, destinations below price, missing labels, order details, three Details tabs, marketplaces, outcomes, search, day navigation, orders and buyouts")
                return@runCatching
            }
            if(navigationOnly){
                check(app.packageName.endsWith(".debug"))
                startActivitySync(Intent(app,MainActivity::class.java).setAction("workshop.sales").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                Thread.sleep(800)
                runOnMainSync{app.navigate(3)}
                Thread.sleep(800)
                waitForIdleSync()
                check(app.tab==3)
                val browser=Engine::class.java.getDeclaredField("web").apply{isAccessible=true}.get(app.engine) as android.webkit.WebView
                val checkSize=java.util.concurrent.CompletableFuture<String>()
                runOnMainSync{
                    browser.evaluateJavascript("""(()=>{
                        const cards=[...document.querySelectorAll('.day-card [data-copy-sku]')]
                        cards[0].closest('summary').scrollIntoView()
                        return cards.length>=2 && cards.every(b=>{
                            const range=document.createRange()
                            range.selectNodeContents(b.parentElement.firstChild)
                            const button=b.getBoundingClientRect()
                            return button.width>=47.9 && button.height>=47.9 && button.right<=innerWidth &&
                              [...range.getClientRects()].every(r=>button.left-r.right>=11.5)
                        })
                    })()"""){checkSize.complete(it)}
                }
                check(checkSize.get(4,TimeUnit.SECONDS)=="true"){"SKU spacing"}
                Thread.sleep(400)
                val shot=checkNotNull(uiAutomation.takeScreenshot())
                File(app.cacheDir,"navigation.png").outputStream().use{out->shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)}
                shot.recycle()
                result.putString("result","PASS second tab, SKU spacing")
                return@runCatching
            }
            val secret=ByteArray(32).also{java.security.SecureRandom().nextBytes(it)}
            val config=JSONObject().put("space",keys.space).put("key",android.util.Base64.encodeToString(secret,2))
            fun event(source:String):String {
                val cipher=javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
                cipher.init(javax.crypto.Cipher.ENCRYPT_MODE,javax.crypto.spec.SecretKeySpec(secret,"AES"))
                val event=JSONObject("""{"source":"$source","id":"fixture","total":"498 ₽","orderedAt":"$now","lines":[{"sku":"demo-1","name":"Тестовый товар","quantity":2,"price":249,"currency":"RUB","imageUrl":"https://cdn1.ozone.ru/test.jpg"}]}""").put("sent",System.currentTimeMillis())
                event.put("summary",JSONObject("""{"at":${System.currentTimeMillis()},"days":[{"date":"$today","ozon":{"orders":4,"buyouts":2}}]}"""))
                // Orders have no link in the packet. Buyouts have neither a usable URL
                // nor a local product, only the encrypted thumbnail.
                val line=event.getJSONArray("lines").getJSONObject(0)
                line.remove("imageUrl")
                if(exceptionsMode!=null)event.put("orderedAt",startOfDay.plusSeconds(60).toString())
                if(source.endsWith("buyout") || exceptionsMode!=null){
                    line.put("sku","demo-2")
                    line.put("imageUrl","https://cdn1.ozone.ru/missing.jpg")
                    val small=android.graphics.Bitmap.createBitmap(60,80,android.graphics.Bitmap.Config.ARGB_8888)
                    small.eraseColor(android.graphics.Color.BLUE)
                    val output=ByteArrayOutputStream()
                    small.compress(android.graphics.Bitmap.CompressFormat.JPEG,60,output)
                    event.put("preview",android.util.Base64.encodeToString(output.toByteArray(),2))
                }
                return android.util.Base64.encodeToString(cipher.iv+cipher.doFinal(event.toString().toByteArray()),2)
            }
            if(exceptionsMode!=null){
                val blocked=exceptionsMode=="exceptionsBlocked"
                check(OrderNotice.available(app,OrderNotice.cancels) == !blocked){"Unexpected cancellation channel state"}
                check(OrderNotice.available(app,OrderNotice.returns))
                check(!MacLink.receive(app,config,event("other-return")))
                check(!MacLink.receive(app,JSONObject(config.toString()).put("space","other"),event("wb-return")))
                val taps=mutableListOf<Pair<String,PendingIntent>>()
                for(market in listOf("wb","ozon"))for(kind in listOf("cancel","return")){
                    val source="$market-$kind"
                    val tag="$source:fixture"
                    val packet=event(source)
                    val cancel=kind=="cancel"
                    val disabled=cancel&&blocked
                    check(MacLink.receive(app,config,packet) == !disabled)
                    Thread.sleep(350)
                    val card=nm.activeNotifications.singleOrNull{it.tag==tag}?.notification
                    if(disabled){
                        check(card==null)
                        continue
                    }
                    checkNotNull(card)
                    check(card.channelId==if(cancel)OrderNotice.cancels else OrderNotice.returns)
                    val label=if(cancel)"Отмена" else "Возврат"
                    val name=if(market=="wb")"WB" else "Ozon"
                    check(card.extras.getCharSequence(Notification.EXTRA_TITLE).toString()=="$label · $name · 498 ₽")
                    val text=card.extras.getCharSequence(Notification.EXTRA_TEXT).toString()
                    check("demo-2" in text && "2 × 249 ₽" in text && card.getLargeIcon()!=null)
                    check(app.inbox.find(keys.space,tag)==null)
                    taps.add(market to card.contentIntent)
                    nm.cancel(tag,91)
                    check(MacLink.receive(app,config,packet))
                    Thread.sleep(250)
                    check(nm.activeNotifications.none{it.tag==tag}){"Duplicate $source"}
                }
                check(app.inbox.unread(keys.space)==0L)
                // The worker coalesces pushes and waits two seconds after the last packet.
                for(attempt in 1..100){
                    if(reads.get()>=2)break
                    Thread.sleep(100)
                }
                check(reads.get()>=2){"No Firebase refresh"}
                startActivitySync(Intent(app,MainActivity::class.java).setAction("workshop.sales").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                val web=Engine::class.java.getDeclaredField("web").apply{isAccessible=true}.get(app.engine) as android.webkit.WebView
                for((market,tap) in taps){
                    runOnMainSync{app.navigate(0)}
                    tap.send()
                    var opened=false
                    for(attempt in 1..60){
                        Thread.sleep(100)
                        if(app.tab!=3 || app.salesDetail!="returns:$today:$market")continue
                        val value=java.util.concurrent.CompletableFuture<String>()
                        runOnMainSync{web.evaluateJavascript("""(()=>{
                            const panel=document.querySelector('.day-ledger')
                            return panel?.offsetWidth>0 && panel.querySelectorAll('.day-switch button')[2].ariaPressed==='true' &&
                                panel.querySelector('[type=date]').value==='$today' && panel.querySelector('select').value==='$market'
                        })()"""){value.complete(it)}}
                        if(value.get(4,TimeUnit.SECONDS)=="true"){opened=true;break}
                    }
                    check(opened){"Wrong Details route for $market"}
                }
                result.putString("result","PASS cancellation blocked=$blocked, returns, WB/Ozon, price, quantity, preview, duplicate, account, inbox, Details day and market, Firebase")
                return@runCatching
            }
            val packet=event("ozon-fbs")
            check(runCatching{MacLink.receive(app,config,"xxxx"+packet)}.isFailure)
            check(MacLink.receive(app,config,packet))
            check(!File(app.noBackupFilesDir,"live-widget-${keys.space}.json").exists())
            check(MacLink.receive(app,config,event("ozon-buyout")))
            Thread.sleep(500)
            val notice=nm.activeNotifications.single{it.tag=="ozon-fbs:fixture"}.notification
            val extras=notice.extras
            check(extras.getString(Notification.EXTRA_TEMPLATE)==Notification.BigPictureStyle::class.java.name){"style"}
            check(extras.getCharSequence(Notification.EXTRA_TITLE).toString()=="Заказ · Ozon FBS · 498 ₽ · 2 шт."){"total"}
            check(extras.getCharSequence(Notification.EXTRA_TEXT).toString().contains("demo-1")){"sku"}
            check(notice.getLargeIcon()!=null){"no thumbnail"}
            val sale=nm.activeNotifications.single{it.id==91&&it.notification.channelId==OrderNotice.purchases}
            check(sale.notification.extras.getString(Notification.EXTRA_TEMPLATE)==Notification.BigTextStyle::class.java.name){"preview stretched"}
            result.putString("photoSize","PASS original expanded, fallback thumbnail only")
            val caption=sale.notification.extras.getCharSequence(Notification.EXTRA_TITLE).toString()
            val details=sale.notification.extras.getCharSequence(Notification.EXTRA_TEXT).toString()
            check(caption=="Выкуп · Ozon · 498 ₽"&&"demo-2" in details&&"249" in details&&"Тестовый товар" in details){"$caption $details"}
            check(sale.notification.getLargeIcon()!=null&&sale.notification.contentIntent!=notice.contentIntent)
            result.putString("buyout","PASS cold catalogue order photo and encrypted buyout thumbnail without CDN, price and SKU")
            for(i in 1..40){
                if(JSONObject(file.readText()).getJSONArray("orderOutbox").length()==0)break
                Thread.sleep(100)
            }
            check(JSONObject(file.readText()).getJSONArray("orderOutbox").length()==0){"ack"}
            check(MainActivity.visible==null)
            Thread.sleep(7000) // Allow visual inspection of the system shade before teardown.
            if(workerOnly){
                check(reads.get()>=2){"No Firebase refresh after encrypted event"}
                check(!JSONObject(file.readText()).has("summary"))
                result.putString("result","PASS encrypted event queued a fresh Firestore read, no legacy summary")
                return@runCatching
            }
            val inbox=app.inbox
            val space=keys.space
            val token="ozon-fbs:fixture"
            check(inbox.unread(space)==1L)
            check(inbox.find("another-account",token)==null)
            val second=JSONObject(inbox.find(space,token)!!).put("source","wb-fbs").put("id","fixture")
            check(OrderNotice.show(app,space,second))
            val wb=nm.activeNotifications.single{it.tag=="wb-fbs:fixture"}.notification
            check(wb.extras.getCharSequence(Notification.EXTRA_TITLE).toString()=="Заказ · WB FBS · 498 ₽ · 2 шт.")
            check(MacLink.receive(app,config,event("wb-buyout")))
            Thread.sleep(400)
            val wbSale=nm.activeNotifications.single{it.tag=="wb-buyout:fixture"}.notification
            check(wbSale.extras.getCharSequence(Notification.EXTRA_TITLE).toString()=="Выкуп · WB · 498 ₽")
            nm.cancel("wb-buyout:fixture",91)
            result.putString("titles","PASS WB and Ozon order and buyout titles")
            check(wb.contentIntent!=notice.contentIntent)
            check(OrderNotice.belongsTo(app,space,"wb-fbs:fixture",wb))
            check(!OrderNotice.belongsTo(app,"other-space","wb-fbs:fixture",wb))
            nm.cancel("wb-fbs:fixture",91)
            check(inbox.unread(space)==2L)
            startActivitySync(Intent(app,MainActivity::class.java).setAction("workshop.sales").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            Thread.sleep(1500)
            notice.contentIntent.send()
            for(i in 1..60){
                if(inbox.unread(space)==1L)break
                Thread.sleep(100)
            }
            check(app.salesDetail=="order:ozon-fbs:fixture"){"wrong route: "+app.salesDetail}
            check(JSONArray(inbox.page(space,0,"read")).getJSONObject(0).getString("source")=="ozon-fbs")
            check(JSONArray(inbox.page(space,0,"unread")).getJSONObject(0).getString("source")=="wb-fbs")
            check(OrderNotice.show(app,space,JSONObject(inbox.find(space,token)!!)))
            check(inbox.unread(space)==1L && JSONArray(inbox.page(space,0)).length()==2)
            Thread.sleep(3800)
            runOnMainSync{app.goBack()}
            Thread.sleep(3800)
            check(app.salesDetail=="inbox")
            runOnMainSync{app.openOrder("wb-fbs:fixture")}
            for(i in 1..40){
                if(inbox.unread(space)==0L)break
                Thread.sleep(100)
            }
            check(inbox.unread(space)==0L){"in-app read"}
            check(inbox.mark(space,token,false)&&inbox.unread(space)==1L)
            // Orders fetched before notifications were turned on have no inbox entry.
            val noNotice="ozon-fbs:existing"
            val web=Engine::class.java.getDeclaredField("web").apply{isAccessible=true}.get(app.engine) as android.webkit.WebView
            fun js(code:String):String {
                val value=java.util.concurrent.CompletableFuture<String>()
                runOnMainSync{web.evaluateJavascript(code){value.complete(it)}}
                return value.get(4,TimeUnit.SECONDS)
            }
            runOnMainSync{app.navigate(0,"inbox")}
            Thread.sleep(800)
            fun capture(name:String){
                waitForIdleSync()
                uiAutomation.takeScreenshot()?.let{shot->
                    File(app.cacheDir,"$name.png").outputStream().use{out->shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)}
                    shot.recycle()
                }
            }
            fun checkInbox(){
                check(js("""(()=>{
                    const actions=[...document.querySelectorAll('.notice-actions button')]
                    const filters=[...document.querySelectorAll('.notice-filters button')]
                    const active=filters.filter(b=>b.ariaPressed==='true')
                    return actions.length===2 && filters.length===3 && active.length===1 &&
                      new Set([...actions,...active].map(b=>getComputedStyle(b).backgroundColor)).size===3 &&
                      [...actions,...filters].every(b=>b.offsetHeight>=48 && b.offsetWidth>=48 &&
                        b.scrollWidth<=b.clientWidth+1 && b.getBoundingClientRect().right<=innerWidth+1)
                })()""")=="true"){"inbox buttons"}
            }
            checkInbox()
            capture("inbox")
            js("document.documentElement.classList.add('dark');document.querySelectorAll('.notice-filters button')[1].click()")
            Thread.sleep(400)
            checkInbox()
            capture("inboxDark")
            js("document.documentElement.classList.remove('dark');document.querySelector('.notice-filters button').click()")
            result.putString("inboxStyle","PASS actions, filters, light and dark")
            val readAll="document.querySelector('.notice-actions button:last-child')"
            check(js("!$readAll.hidden")=="true")
            js("$readAll.click()")
            check(inbox.unread(space)==0L && inbox.isRead(space,token))
            check(js("$readAll.hidden")=="true")
            check(JSONArray(inbox.page(space,0,"read")).length()==2)
            result.putString("bulk","PASS read all from WebView")
            check(inbox.find(space,noNotice)==null)
            fun tapTab(index:Int){
                val rect=android.graphics.Rect()
                runOnMainSync{
                    val root=checkNotNull(MainActivity.visible).window.decorView
                    root.getWindowVisibleDisplayFrame(rect)
                    val x=root.width*(2*index+1)/10
                    val y=rect.bottom-(40*root.resources.displayMetrics.density).toInt()
                    rect.set(x,y,x,y)
                }
                val now=android.os.SystemClock.uptimeMillis()
                for(action in listOf(0,1)){
                    val touch=android.view.MotionEvent.obtain(now,android.os.SystemClock.uptimeMillis(),action,
                        rect.exactCenterX(),rect.exactCenterY(),0)
                    touch.source=android.view.InputDevice.SOURCE_TOUCHSCREEN
                    try{check(uiAutomation.injectInputEvent(touch,true))}finally{touch.recycle()}
                }
                Thread.sleep(800)
            }
            tapTab(0)
            check(app.tab==0 && app.salesDetail==null)
            capture("salesNav")
            tapTab(2)
            check(app.tab==0 && app.salesDetail=="orders")
            capture("ordersNav")
            val button="document.querySelector('[data-open-order=\"$noNotice\"]')"
            check(js("!!$button")=="true"){"missing action"}
            val copy="$button.parentElement.querySelector('[data-copy-sku]')"
            check(js("[$button,$copy,$copy.previousElementSibling].every(e=>e.getBoundingClientRect().right<=innerWidth && e.scrollWidth<=e.clientWidth+1)")=="true"){"order overflow"}
            js("$copy.click()")
            Thread.sleep(350)
            check(js("$copy.title").contains("Артикул скопирован")){"copy failed"}
            val clipboard=app.getSystemService(android.content.ClipboardManager::class.java)
            check(clipboard.primaryClip?.getItemAt(0)?.text?.toString()=="demo_long_product_for_copy_check_10_20_blue"){"wrong sku"}
            result.putString("copy","PASS full SKU")
            js("window.addEventListener('error',e=>window.testError=e.message); $button.click()")
            Thread.sleep(800)
            check(app.salesDetail=="order:$noNotice")
            check(js("document.querySelector('.order-view')?.textContent.includes('Шаблон')")=="true"){
                "missing detail: "+js("[window.testError,typeof Android.savedOrder('$noNotice'),document.querySelector('#notice')?.textContent]")
            }
            check(js("!document.querySelector('.notice-toggle')")=="true")
            runOnMainSync{app.goBack()}
            check(app.salesDetail=="orders")
            val costs="""{"format":"workshop-costs-v1","items":[{"article":"Товар 1","costKop":12345,"ozonSkus":["123"]}]}"""
            fun prices(text:String?,apply:Boolean):Int {
                val value=java.util.concurrent.CompletableFuture<Int>()
                runOnMainSync{app.reports().costList(text,apply){count,_->value.complete(count)}}
                return value.get(4,TimeUnit.SECONDS)
            }
            check(prices(costs,false)==1 && prices(null,false)==0)
            check(prices(costs,true)==1 && prices(null,false)==1)
            check(prices("wrong",true)==0 && prices(null,false)==1)
            check(JSONObject(file.readText()).getJSONObject("unitCosts").getJSONArray("items").getJSONObject(0).getInt("costKop")==12345)
            runOnMainSync{app.navigate(1,"accruals",openDaily=true)}
            val yesterday=java.time.LocalDate.now(java.time.ZoneId.of("Europe/Moscow")).minusDays(1).toString()
            check(js("Array.from(document.querySelectorAll('.ozon-analytics input[type=date]'),e=>e.value)")=="""["$yesterday","$yesterday"]""")
            val first=java.time.LocalDate.now(java.time.ZoneId.of("Europe/Moscow")).withDayOfMonth(1)
            for(month in 1..2){
                runOnMainSync{app.navigate(1,"accruals",openDaily=true,month=month)}
                val start=if(month==1)first else first.minusMonths(1)
                val end=if(month==1)maxOf(first.toString(),yesterday) else first.minusDays(1).toString()
                check(js("Array.from(document.querySelectorAll('.ozon-analytics input[type=date]'),e=>e.value)")=="""["$start","$end"]""")
            }
            runOnMainSync{app.navigate(1,"profit")}
            check(js("document.body.dataset.tone")=="\"finance\"")
            check(js("document.querySelectorAll('.profit-page:not([hidden]) article').length>0")=="true")
            check(js("document.documentElement.scrollWidth<=window.innerWidth")=="true")
            waitForIdleSync()
            Thread.sleep(400)
            uiAutomation.takeScreenshot()?.let{shot->
                File(app.cacheDir,"profit.png").outputStream().use{out->shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)}
                shot.recycle()
            }
            js("document.querySelector('.profit-data').click()")
            waitForIdleSync()
            Thread.sleep(300)
            check(js("document.querySelectorAll('.finance-history:not([hidden]) [data-month]').length")=="2")
            check(js("document.documentElement.scrollWidth<=window.innerWidth")=="true")
            waitForIdleSync()
            Thread.sleep(400)
            val snapshot=uiAutomation.takeScreenshot()
            if(snapshot!=null){
                File(app.cacheDir,"financeHistory.png").outputStream().use{out->
                    snapshot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)
                }
                snapshot.recycle()
            }
            runOnMainSync{app.navigate(1,"accruals")}
            check(js("document.querySelector('.finance-history').hidden")=="true")
            for((report,tone) in listOf("accruals" to "finance","promotion" to "promotion","clusters" to "analytics","funnel" to "analytics","product-orders" to "orders")){
                runOnMainSync{app.navigate(1,report)}
                Thread.sleep(800)
                check(js("document.body.dataset.tone")=="\"$tone\"")
                capture(report)
                if(report=="promotion"){
                    checkCampaigns(app,::js,::capture)
                    result.putString("campaign","PASS dates, 17 metrics, chart, campaigns, Android and on-screen Back")
                    js("document.querySelector('#demo-comparison').remove()")
                }
            }
            runOnMainSync{app.navigate(0)}
            Thread.sleep(800)
            val ledger="document.querySelector('.day-ledger')"
            check(js("!document.querySelector('#sales-workspace .day-ledger')")=="true")
            tapTab(1)
            check(app.tab==3 && js("$ledger.offsetWidth>0")=="true"){"second tab"}
            check(js("document.querySelector('#sales-workspace').hidden")=="true")
            Thread.sleep(250)
            js("$ledger.scrollIntoView()")
            Thread.sleep(400)
            check(js("$ledger.offsetWidth>0 && $ledger.scrollWidth<=$ledger.clientWidth+1")=="true"){"day layout"}
            capture("day")
            val line="$ledger.querySelector('.day-card')"
            fun photoTest(){
                js("""(()=>{const photo=$line.querySelector('img')
                  const c=Object.assign(document.createElement('canvas'),{width:160,height:180})
                  const ctx=c.getContext('2d')
                  ctx.fillStyle='#ff9800';ctx.fillRect(0,0,160,180)
                  ctx.fillStyle='#1565c0';ctx.fillRect(50,60,60,60)
                  photo.src=c.toDataURL()
                  photo.hidden=false;photo.loading='eager'
                })()""")
                Thread.sleep(350)
                js("$line.querySelector('img').click()")
                val viewer="document.querySelector('dialog.order-photo')"
                check(js("$viewer.open && !$line.parentElement.open")=="true"){"photo open"}
                js("$viewer.querySelectorAll('button')[2].click()")
                check(js("$viewer.querySelector('img').style.transform.includes('scale(1.5)')")=="true"){"zoom"}
                check(js("$viewer.querySelector('img').offsetWidth>160")=="true"){"fit small photo"}
                Thread.sleep(250)
                capture("zoom")
                check(app.photoVisible)
                sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK)
                Thread.sleep(400)
                check(!app.photoVisible)
                check(js("!$viewer.open && $line.offsetHeight>0 && !$line.parentElement.open")=="true"){"photo back"}
                js("$ledger.querySelector('[type=search]').dispatchEvent(new Event('input'))")
            }
            check(js("$line.querySelector('.order-scheme').innerText.includes('FBS')")=="true"){"scheme"}
            photoTest()
            val longCopy="$ledger.querySelector('[data-copy-sku^=demo_long]')"
            js("$longCopy.click()")
            Thread.sleep(300)
            check(js("$longCopy.classList.contains('is-copied') && !$longCopy.closest('details').open && $longCopy.scrollWidth<=$longCopy.clientWidth+1")=="true"){"copy long article"}
            check(clipboard.primaryClip?.getItemAt(0)?.text?.toString()=="demo_long_product_for_copy_check_10_20_blue")
            // Let the Android clipboard overlay clear before tapping the bottom navigation.
            Thread.sleep(6000)
            result.putString("sizes",js("Array.from(document.querySelectorAll('.day-ledger,.day-list,.day-list details,.day-card')).map(x=>[x.tagName,x.offsetWidth,x.offsetHeight,getComputedStyle(x).display])"))
            check(js("$line.offsetHeight>0 && $line.parentElement.parentElement.clientHeight>0")=="true"){"day card"}
            js("$line.click();$line.scrollIntoView()")
            Thread.sleep(500)
            capture("dayItem")
            check(js("$line.parentElement.open && $line.parentElement.innerText.includes('498')")=="true"){"order detail"}
            js("$ledger.querySelector('.day-step button').click()")
            check(js("$ledger.querySelector('input').value!==$ledger.querySelector('input').max")=="true")
            js("$ledger.querySelector('.day-step button:last-child').click()")
            runOnMainSync{app.navigate(0,"orders")}
            Thread.sleep(600)
            check(js("$ledger.offsetWidth===0")=="true"){"orders navigation"}
            tapTab(1)
            check(app.tab==3 && js("$ledger.offsetWidth>0")=="true")
            js("$ledger.querySelector('.day-switch button:nth-child(2)').click()")
            check(js("$ledger.querySelector('.day-switch button:nth-child(2)').ariaPressed")=="\"true\"")
            js("$ledger.querySelector('.day-load').click()")
            for(attempt in 1..60){
                if(js("!$ledger.querySelector('.day-load').disabled")=="true")break
                Thread.sleep(100)
            }
            check(js("$line.offsetHeight>0")=="true"){"buyout card "+js("$ledger.querySelector('[role=status]').innerText")}
            photoTest()
            result.putString("photoZoom","PASS order, buyout, zoom, Back")
            js("$line.querySelector('[data-copy-sku]').click()")
            Thread.sleep(350)
            check(js("!$line.parentElement.open")=="true")
            check(clipboard.primaryClip?.getItemAt(0)?.text?.toString()=="demo-1")
            Thread.sleep(6000)
            result.putString("copyDay","PASS order, buyout, clipboard, no expansion")
            js("$line.click();$line.scrollIntoView()")
            Thread.sleep(450)
            capture("daySale")
            check(js("['Тестовый товар','Ozon','2 шт.','100','200','249'].every(t=>$line.parentElement.innerText.includes(t))")=="true"){"buyout detail"}
            check(js("$line.querySelector('img')?.src.includes('test.jpg')")=="true"){"photo URL"}
            result.putString("ledger","PASS day layout, date arrows, orders, buyouts, order and sale amounts, photo URL")
            tapTab(3)
            check(app.tab==1)
            tapTab(4)
            check(app.tab==2)
            capture("settings")
            result.putString("finance","PASS preview, save, reject invalid, yesterday, month routes and finance history view")
            result.putString("result","PASS no local alerts, AES-GCM, cold Ozon photo, two distinct intents, dismissal, filters, status, account, detail routes")
        }.onFailure{result.putString("failure",it.stackTraceToString().take(800))}.isSuccess
        finish(if(ok)Activity.RESULT_OK else Activity.RESULT_CANCELED,result)
    }
}
