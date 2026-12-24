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
    private val photos=Executors.newFixedThreadPool(3)
    private fun manager(c:Context)=c.getSystemService(NotificationManager::class.java)
    fun register(c:Context){
        manager(c).createNotificationChannel(NotificationChannel(channel,"Новые заказы WB и Ozon",NotificationManager.IMPORTANCE_HIGH))
    }
    fun enabled(c:Context)=manager(c).areNotificationsEnabled() &&
        manager(c).getNotificationChannel(channel)?.importance!=NotificationManager.IMPORTANCE_NONE
    fun clear(c:Context){
        val nm=manager(c)
        nm.activeNotifications.filter{it.notification.channelId==channel}.forEach{nm.cancel(it.tag,it.id)}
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
    fun show(app:Workshop,space:String,order:JSONObject,test:Boolean=false):Boolean {
        if(!enabled(app)||space!=app.keys.space)return false
        val rows=order.getJSONArray("lines")
        val market=if(test)"Тест" else when(order.getString("source")){
            "wb-fbs","wb-fbw"->"WB"
            "ozon-fbs","ozon-fbo"->"Ozon"
            else->return false
        }
        val id=order.getString("source")+":"+order.getString("id")
        val items=List(rows.length()){rows.getJSONObject(it)}
        val count=items.sumOf{it.getLong("quantity")}
        val probe=test && order.optString("source")=="probe"
        val title=if(probe)"Проверка работы в фоне" else if(test)"Проверка уведомлений · не заказ" else "$market · $count шт. · "+order.getString("total")
        val text=if(probe)items.first().getString("name") else items.joinToString("\n"){
            val sku=it.getString("sku").ifBlank{"без артикула"}
            val name=it.optString("name")
            "$sku · "+it.getLong("quantity")+" шт."+(if(name.isBlank()||name==sku)"" else " · "+name.take(120))
        }
        val intent=if(test)Intent(app,MainActivity::class.java).setAction(if(probe)"workshop.settings" else "workshop.sales")
            else orderIntent(app,space,id)
        val pending=PendingIntent.getActivity(app,91,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder=Notification.Builder(app,channel).setSmallIcon(R.drawable.workshop).setColor(app.getColor(R.color.workshop_notification)).setContentTitle(title)
            .setContentText(text.replace('\n',' ')).setStyle(Notification.BigTextStyle().bigText(text))
            .setCategory(Notification.CATEGORY_EVENT).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(pending).setAutoCancel(true).setOnlyAlertOnce(true)
        val urls=items.flatMap{item->
            val extra=item.optJSONArray("photos")
            listOf(item.optString("imageUrl"))+List(extra?.length()?:0){extra!!.optString(it)}
        }.filter{it.startsWith("https://")}.distinct().take(5)
        val task=if(urls.isEmpty())null else photos.submit<Bitmap?>{
            urls.firstNotNullOfOrNull{address->
                if(Thread.currentThread().isInterrupted)null
                else runCatching{picture(orderImageUrl(address))}.getOrNull()
            }
        }
        fun publish():Boolean {
            if(space!=app.keys.space || !enabled(app))return false
            val notification=builder.build()
            if(test)manager(app).notify(id,91,notification)
            else app.inbox.publish(space,id,order){manager(app).notify(id,91,notification)}
            return true
        }
        if(task==null)return publish()
        // Deliver text on a slow connection and update the same card silently.
        var sent=false
        val bitmap=try{
            task.get(1800,TimeUnit.MILLISECONDS)
        }catch(e:java.util.concurrent.TimeoutException){
            sent=publish()
            runCatching{task.get(7,TimeUnit.SECONDS)}.getOrNull()
        }catch(e:Exception){null}finally{task.cancel(true)}
        if(bitmap!=null){
            if(sent&&manager(app).activeNotifications.none{it.id==91&&it.tag==id})return true
            val summary=text.replace('\n',' ')
            val picture=Notification.BigPictureStyle().bigPicture(bitmap).setSummaryText(summary)
            if(android.os.Build.VERSION.SDK_INT>=31){
                picture.showBigPictureWhenCollapsed(true).setContentDescription(summary)
            }
            val scale=minOf(1f,144f/maxOf(bitmap.width,bitmap.height))
            builder.setLargeIcon(Bitmap.createScaledBitmap(bitmap,(bitmap.width*scale).toInt().coerceAtLeast(1),
                (bitmap.height*scale).toInt().coerceAtLeast(1),true)).setStyle(picture)
            if(runCatching{publish()}.getOrDefault(false))return true
            builder.setLargeIcon(null as Bitmap?).setStyle(Notification.BigTextStyle().bigText(text))
        }
        return sent||publish()
    }
}
