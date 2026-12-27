package ru.tpskym.workshop

import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.time.LocalDate
import java.time.ZoneId

// This digest is the account-specific input to the shared, encrypted feed.
// Neither the source tokens nor the digest are written to the widget store.
internal fun liveKeyFor(keys:Keys):String {
    if(keys.wb.isBlank() && keys.client.isBlank())return ""
    val input=listOf("workshop:live:v1",keys.wb.trim(),keys.client.trim(),keys.ozon.trim()).joinToString("\n")
    return MessageDigest.getInstance("SHA-256").digest(input.toByteArray()).joinToString(""){"%02x".format(it)}
}

private const val liveRoot="https://firestore.googleapis.com/v1/projects/masterskaya-513511/databases/(default)/documents/live/"
private val liveId=Regex("[0-9a-f]{64}")
internal fun liveReadAllowed(address:String,method:String,body:String)=
    method=="GET" && body.isEmpty() && address.startsWith(liveRoot) && liveId.matches(address.removePrefix(liveRoot))

private val moscow=ZoneId.of("Europe/Moscow")
private val markets=listOf("wb","ozon")
internal fun checkedSummary(raw:JSONObject,now:Long=System.currentTimeMillis()):JSONObject? {
    val at=raw.optLong("at")
    if(at !in (now-3600000)..(now+300000))return null
    val date=java.time.Instant.ofEpochMilli(at).atZone(moscow).toLocalDate()
    val days=raw.optJSONArray("days")?:return null
    val result=JSONObject().put("at",at)
    for(i in 0 until minOf(2,days.length())){
        val part=days.optJSONObject(i)?:continue
        val day=part.optString("date")
        if(day!=date.toString()&&day!=date.minusDays(1).toString())continue
        val out=JSONObject()
        for(name in markets){
            val counts=part.optJSONObject(name)?:continue
            val safe=JSONObject()
            for(key in listOf("orders","buyouts","rawOrders")){
                val n=counts.opt(key) as? Number?:continue
                if(n.toInt() in 0..1000000 && n.toDouble()==n.toInt().toDouble())safe.put(key,n.toInt())
            }
            if(safe.length()>0)out.put(name,safe)
        }
        if(out.length()>0)result.put(day,out)
    }
    return result.takeIf{it.length()>1}
}

// Overlay on a fresh in-memory copy only. Never write estimates to the reports
// database or mix them with a newer complete refresh from the server.
internal fun overlayMacSummary(data:JSONObject,summary:JSONObject,keys:Keys,today:LocalDate=LocalDate.now(moscow)){
    val at=summary.optLong("at")
    val names=markets.filter{if(it=="wb")keys.wb.isNotBlank() else keys.client.isNotBlank()}
    if(at<=0 || names.isEmpty() || !summary.has(today.toString()))return
    fun count(day:LocalDate,market:String,field:String):Int?=
        summary.optJSONObject(day.toString())?.optJSONObject(market)?.optInt(field,-1)?.takeIf{it>=0}
    for(section in names+listOf("all","buyouts","created","combined")){
        val d=data.optJSONObject(section)?:JSONObject()
        val refreshed=if(section=="combined")d.optLong("ordersStamp") else d.optLong("refreshedAt",d.optLong("stamp"))
        if(refreshed>=at)continue
        val expected=if(section in names)listOf(section) else names
        val field=if(section=="buyouts")"buyouts" else "orders"
        fun total(date:LocalDate):Int? {
            var n=0
            for(name in expected){
                // Fallback processing dates are included on the regular chart,
                // but the separate "created today" counter requires created_at.
                val raw=if(field=="orders" && section!="created")count(date,name,"rawOrders") else null
                n+=raw?:count(date,name,field)?:return null
            }
            return n
        }
        val value=total(today)?:continue
        val previous=total(today.minusDays(1))
        if(section=="created"){
            val current=JSONObject().put("day",today.toString()).put("stamp",at).put("live",true).put("total",value)
            for(name in names)current.put(name,count(today,name,field))
            data.put(section,current)
            continue
        }
        val combined=section=="combined"
        if(combined && d.optString("day")!=today.toString())continue
        val key=if(combined)"orderBars" else "bars"
        val same=d.optString("day")==today.toString()
        val bars=if(same)d.optJSONArray(key)?:JSONArray() else JSONArray()
        val aligned=if(bars.length()>=7)bars else JSONArray().apply{
            repeat(7-bars.length()){put(JSONObject.NULL)}
            for(i in 0 until bars.length())put(bars.opt(i))
        }
        val last=aligned.length()-1
        val changed=aligned.optInt(last,-1)!=value ||
            (previous!=null && aligned.optInt(last-1,-1)!=previous)
        aligned.put(last,value)
        if(previous!=null)aligned.put(last-1,previous)
        d.put(key,aligned)
        if(combined){
            d.put("ordersStamp",at)
            continue
        }
        d.put("stamp",at).put("refreshedAt",at).put("live",true).put("day",today.toString()).put("today",value)
        if(changed || !same){
            // Historical rank and averages cannot be inferred from a two-day push.
            for(k in listOf("rank","total","avg","rolling"))d.remove(k)
            val prior=if(same)d.optJSONArray("priorDays") else null
            val yesterday=aligned.optInt(last-1,-1)
            if(prior!=null && yesterday>=0){
                val counts=List(prior.length()){prior.getInt(it)}+listOf(yesterday,value)
                val total=d.optLong("priorTotal",counts.dropLast(2).sum().toLong())+yesterday+value
                d.put("total",total).put("days",counts.size)
                d.put("avg",kotlin.math.floor(counts.average()*100+0.5)/100)
                d.put("rank",1+counts.count{it>value})
            }
            val smooth=if(same)d.optJSONArray("smooth")?:JSONArray() else JSONArray()
            val averages=JSONArray()
            for(i in 0..last){
                val values=if(i<4)emptyList() else (i-4..i).mapNotNull{j->aligned.optInt(j,-1).takeIf{it>=0}}
                if(values.size==5)averages.put(values.sum()/5.0)
                else averages.put(if(i<last-1)smooth.opt(i)?:JSONObject.NULL else JSONObject.NULL)
            }
            d.put("smooth",averages).put("rolling",averages.opt(last))
        }
        data.put(section,d)
    }
}
