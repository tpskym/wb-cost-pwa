package ru.tpskym.workshop

import android.app.*
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

internal object OrderNotice {
    const val channel="new-orders"
    const val purchases="new-buyouts"
    const val cancels="new-cancels"
    const val returns="new-returns"
    val channels=mapOf(channel to "Новые заказы",purchases to "Выкупы WB и Ozon",
        cancels to "Отмены WB и Ozon",returns to "Возвраты WB и Ozon")
    fun channelFor(source:String)=when(source){
        "wb-fbs","wb-fbw","ozon-fbs","ozon-fbo"->channel
        "wb-buyout","ozon-buyout"->purchases
        "wb-cancel","ozon-cancel"->cancels
        "wb-return","ozon-return"->returns
        else->null
    }
    private val photos=Executors.newFixedThreadPool(3)
    private fun manager(c:Context)=c.getSystemService(NotificationManager::class.java)
    fun register(c:Context){
        channels.forEach{(id,title)->
            manager(c).createNotificationChannel(NotificationChannel(id,title,NotificationManager.IMPORTANCE_HIGH))
        }
    }
    fun available(c:Context,type:String)=manager(c).areNotificationsEnabled() &&
        manager(c).getNotificationChannel(type)?.importance!=NotificationManager.IMPORTANCE_NONE
    fun epoch(c:Context,type:String)=if(available(c,type))1L else 0L
    fun enabled(c:Context)=channels.keys.any{available(c,it)}
    fun clear(c:Context,type:String?=null){
        val nm=manager(c)
        val selected=if(type==null)channels.keys else setOf(type)
        nm.activeNotifications.filter{it.id==91&&it.notification.channelId in selected}
            .forEach{nm.cancel(it.tag,it.id)}
    }
    private fun picture(url:URL,remaining:Int=3):Bitmap? {
        val conn=url.openConnection() as HttpURLConnection
        return try{
            conn.instanceFollowRedirects=false
            conn.connectTimeout=3500
            conn.readTimeout=4000
            val status=conn.responseCode
            if(status in listOf(301,302,303,307,308)&&remaining>0){
                val next=orderImageUrl(conn.getHeaderField("Location")?:return null,url)
                conn.disconnect()
                return picture(next,remaining-1)
            }
            if(status!=200)return null
            val bytes=conn.inputStream.use{input->
                val out=java.io.ByteArrayOutputStream()
                val block=ByteArray(8192)
                while(true){
                    val n=input.read(block)
                    if(n<0)break
                    if(out.size()+n>4*1024*1024)return null
                    out.write(block,0,n)
                }
                out.toByteArray()
            }
            val opts=BitmapFactory.Options().apply{inJustDecodeBounds=true}
            BitmapFactory.decodeByteArray(bytes,0,bytes.size,opts)
            if(opts.outWidth<=0||opts.outHeight<=0)return null
            opts.inJustDecodeBounds=false
            opts.inSampleSize=orderSampleSize(opts.outWidth,opts.outHeight)
            BitmapFactory.decodeByteArray(bytes,0,bytes.size,opts)
        }finally{conn.disconnect()}
    }

    private fun orderIntent(app:Workshop,space:String,id:String)=Intent(app,MainActivity::class.java)
        .setAction("workshop.order").setData(android.net.Uri.Builder().scheme("workshop").authority("order")
            .appendPath(space).appendPath(id).build())
    fun belongsTo(app:Workshop,space:String,id:String,notice:Notification):Boolean {
        val existing=PendingIntent.getActivity(app,91,orderIntent(app,space,id),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_NO_CREATE)?:return false
        return existing==notice.contentIntent
    }
    private fun returnsIntent(app:Workshop,space:String,source:String,order:JSONObject):Intent {
        val day=runCatching{java.time.Instant.parse(order.optString("orderedAt"))
            .atZone(java.time.ZoneId.of("Europe/Moscow")).toLocalDate()}.getOrNull()
        val report=if(day==null)"returns" else "returns:$day:${source.substringBefore('-')}"
        return Intent(app,MainActivity::class.java).setAction("workshop.returns")
            .setData(android.net.Uri.Builder().scheme("workshop").authority("returns")
                .appendPath(space).appendPath(report).build())
    }
    fun show(app:Workshop,space:String,order:JSONObject,test:Boolean=false):Boolean {
        val source=order.getString("source")
        val type=(if(test)channels.keys.firstOrNull{available(app,it)} else channelFor(source))?:return false
        val isOrder=type==channel
        val generation=order.optLong("epoch",epoch(app,type))
        fun allowed()=generation>0 && generation==epoch(app,type) && space==app.keys.space
        if(!allowed())return false
        val rows=order.getJSONArray("lines")
        val market=if(test)"Тест" else if(source.startsWith("wb-"))"WB" else "Ozon"
        val id=source+":"+order.getString("id")
        val marker=java.security.MessageDigest.getInstance("SHA-256").digest((space+":"+id).toByteArray())
            .joinToString(""){"%02x".format(it)}
        val seen=app.getSharedPreferences("delivered",Context.MODE_PRIVATE)
        val cutoff=System.currentTimeMillis()-7*86400000L
        if(!test && seen.getLong(marker,0L)>cutoff)return true
        val items=List(rows.length()){rows.getJSONObject(it)}
        val count=order.optLong("units",items.sumOf{it.getLong("quantity")})
        val probe=test && order.optString("source")=="probe"
        val title=when{
            probe->"Проверка работы в фоне"
            test->"Проверка уведомлений · не заказ"
            isOrder->"Заказ · $market ${source.substringAfter('-').uppercase()} · "+order.getString("total")+" · $count шт."
            else->{
                val label=when(type){cancels->"Отмена";returns->"Возврат";else->"Выкуп"}
                "$label · $market · "+order.getString("total")
            }
        }
        val text=if(probe)items.first().getString("name") else items.joinToString("\n"){
            val sku=it.getString("sku").ifBlank{"без артикула"}
            val name=it.optString("name")
            val quantity=it.getLong("quantity")
            val amount=when{
                isOrder || test->"$quantity шт."
                order.optBoolean("fromReport")->"$quantity шт. · сумма по отчёту"
                quantity==1L || it.isNull("price")->"$quantity шт."
                else->{
                    val price=java.text.NumberFormat.getNumberInstance(java.util.Locale.forLanguageTag("ru-RU")).format(it.getDouble("price"))
                    val currency=if(it.optString("currency")=="RUB")"₽" else it.optString("currency")
                    "$quantity × $price $currency"
                }
            }
            "$sku · $amount"+(if(name.isBlank()||name==sku)"" else " · "+name.take(120))
        } + (if(order.optInt("positions")>items.size)" · показано ${items.size} из ${order.optInt("positions")} позиций" else "")
        val intent=if(test)Intent(app,MainActivity::class.java).setAction(if(probe)"workshop.settings" else "workshop.sales")
            else if(type==purchases)Intent(app,MainActivity::class.java).setAction("workshop.buyouts")
            else if(isOrder)orderIntent(app,space,id)
            else returnsIntent(app,space,source,order)
        val pending=PendingIntent.getActivity(app,91,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder=Notification.Builder(app,type).setSmallIcon(R.drawable.workshop).setColor(app.getColor(R.color.workshop_notification)).setContentTitle(title)
            .setContentText(text.replace('\n',' ')).setStyle(Notification.BigTextStyle().bigText(text))
            .setCategory(Notification.CATEGORY_EVENT).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(pending).setAutoCancel(true).setOnlyAlertOnce(true)
        // FCM may arrive before the first WebView exists. Read just the matching
        // catalogue entry in this account and keep all marketplace keys out of the CDN request.
        val preview=runCatching{
            val encoded=order.optString("preview")
            if(encoded.length !in 4..2400)null else{
                val data=android.util.Base64.decode(encoded,android.util.Base64.DEFAULT)
                val options=BitmapFactory.Options().apply{inJustDecodeBounds=true}
                BitmapFactory.decodeByteArray(data,0,data.size,options)
                if(options.outWidth in 1..160 && options.outHeight in 1..160)
                    BitmapFactory.decodeByteArray(data,0,data.size) else null
            }
        }.getOrNull()
        order.remove("preview")
        val task=photos.submit<Bitmap?>{
            val attempted=mutableSetOf<String>()
            fun load(address:String):Bitmap?{
                if(Thread.currentThread().isInterrupted || attempted.size>=5)return null
                val url=runCatching{orderImageUrl(address)}.getOrNull()?:return null
                if(!attempted.add(url.toString()))return null
                return runCatching{picture(url)}.getOrNull()
            }
            val first=items.first()
            fun links(item:JSONObject):List<String>{
                val extra=item.optJSONArray("photos")
                return listOf(item.optString("imageUrl"))+List(minOf(extra?.length()?:0,5)){extra!!.optString(it)}
            }
            // The current marketplace image takes priority over an older catalogue entry.
            links(first).firstNotNullOfOrNull(::load)
                ?: (if(test)emptyList() else cataloguePhotos(
                    java.io.File(app.noBackupFilesDir,space),first.optString("sku"),market.lowercase()))
                    .firstNotNullOfOrNull(::load)
                ?: preview
                ?: items.drop(1).flatMap(::links).firstNotNullOfOrNull(::load)
        }
        var ours=false
        fun publish():Boolean = synchronized(seen){
            if(!allowed())return false
            if(!test&&!ours&&seen.getLong(marker,0L)>cutoff)return true
            val notification=builder.build()
            if(test||!isOrder)manager(app).notify(id,91,notification)
            else app.inbox.publish(space,id,order){manager(app).notify(id,91,notification)}
            if(!test&&!ours){
                val edit=seen.edit()
                seen.all.forEach{(key,value)->if((value as? Long?:0L)<cutoff)edit.remove(key)}
                edit.putLong(marker,System.currentTimeMillis()).apply()
                ours=true
            }
            true
        }

        // Deliver text on a slow connection and update the same card silently.
        var sent=false
        val downloaded = try {
            task.get(1800, TimeUnit.MILLISECONDS)
        } catch (timeout: java.util.concurrent.TimeoutException) {
            // Keep the preview at icon size while the full image is still loading.
            if (preview != null) builder.setLargeIcon(preview)
            sent = publish()
            runCatching { task.get(6, TimeUnit.SECONDS) }.getOrNull()
        } catch (failed: Exception) {
            null
        } finally {
            task.cancel(true)
        }
        if (sent && (downloaded == null || downloaded === preview)) return true
        val bitmap = downloaded ?: preview
        if(bitmap!=null){
            if(sent&&!ours&&!test)return true
            if(sent&&manager(app).activeNotifications.none{it.id==91&&it.tag==id})return true
            val scale=minOf(1f,144f/maxOf(bitmap.width,bitmap.height))
            builder.setLargeIcon(Bitmap.createScaledBitmap(bitmap,(bitmap.width*scale).toInt().coerceAtLeast(1),
                (bitmap.height*scale).toInt().coerceAtLeast(1),true))
            // Never stretch the tiny FCM preview into a full-width image.
            if (bitmap !== preview && minOf(bitmap.width,bitmap.height) >= 200) {
                val summary=text.replace('\n',' ')
                val picture=Notification.BigPictureStyle().bigPicture(bitmap).setSummaryText(summary)
                if(android.os.Build.VERSION.SDK_INT>=31){
                    picture.showBigPictureWhenCollapsed(true).setContentDescription(summary)
                }
                builder.setStyle(picture)
            }
            if(runCatching{publish()}.getOrDefault(false))return true
            builder.setLargeIcon(null as Bitmap?).setStyle(Notification.BigTextStyle().bigText(text))
        }
        return sent||publish()
    }
}
