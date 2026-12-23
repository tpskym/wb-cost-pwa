package ru.tpskym.workshop

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

private const val OLDER="workshop.older"
private const val NEWER="workshop.newer"
private fun Context.pages()=getSharedPreferences("finance-pages",Context.MODE_PRIVATE)

open class MonthFinance:Dashboard(){
    override fun onReceive(c:Context,i:Intent){
        if(i.action!=OLDER && i.action!=NEWER)return super.onReceive(c,i)
        val id=i.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,-1)
        if(AppWidgetManager.getInstance(c).getAppWidgetInfo(id)?.provider!=ComponentName(c,javaClass))return
        val prefs=c.pages()
        val key=id.toString()
        val offset=prefs.getInt(key,0)+(if(i.action==OLDER)1 else -1)
        prefs.edit().putInt(key,offset.coerceIn(0,4)).apply()
        (c.applicationContext as Workshop).refreshWidgets()
    }
    override fun onDeleted(c:Context,ids:IntArray){
        super.onDeleted(c,ids)
        val edit=c.pages().edit()
        ids.forEach{edit.remove(it.toString()).remove("month-"+it)}
        edit.apply()
    }
}
class CurrentFinance:MonthFinance()
class PreviousFinance:MonthFinance()

private val dayCells=intArrayOf(R.id.monthDay0,R.id.monthDay1,R.id.monthDay2,R.id.monthDay3,R.id.monthDay4,R.id.monthDay5,R.id.monthDay6)
private val netCells=intArrayOf(R.id.monthNet0,R.id.monthNet1,R.id.monthNet2,R.id.monthNet3,R.id.monthNet4,R.id.monthNet5,R.id.monthNet6)
private val runCells=intArrayOf(R.id.monthRun0,R.id.monthRun1,R.id.monthRun2,R.id.monthRun3,R.id.monthRun4,R.id.monthRun5,R.id.monthRun6)
private val netBar=intArrayOf(R.id.monthNetBar0,R.id.monthNetBar1,R.id.monthNetBar2,R.id.monthNetBar3,R.id.monthNetBar4,R.id.monthNetBar5,R.id.monthNetBar6)
private val netLoss=intArrayOf(R.id.monthNetLoss0,R.id.monthNetLoss1,R.id.monthNetLoss2,R.id.monthNetLoss3,R.id.monthNetLoss4,R.id.monthNetLoss5,R.id.monthNetLoss6)
private val runBar=intArrayOf(R.id.monthRunBar0,R.id.monthRunBar1,R.id.monthRunBar2,R.id.monthRunBar3,R.id.monthRunBar4,R.id.monthRunBar5,R.id.monthRunBar6)
private val runLoss=intArrayOf(R.id.monthRunLoss0,R.id.monthRunLoss1,R.id.monthRunLoss2,R.id.monthRunLoss3,R.id.monthRunLoss4,R.id.monthRunLoss5,R.id.monthRunLoss6)

private val netAxis=intArrayOf(R.id.monthNetAxis0,R.id.monthNetAxis1,R.id.monthNetAxis2,R.id.monthNetAxis3,R.id.monthNetAxis4,R.id.monthNetAxis5,R.id.monthNetAxis6)
private val runAxis=intArrayOf(R.id.monthRunAxis0,R.id.monthRunAxis1,R.id.monthRunAxis2,R.id.monthRunAxis3,R.id.monthRunAxis4,R.id.monthRunAxis5,R.id.monthRunAxis6)

private class MoneyScale(values:List<Double?>){
    val split=values.any{it!=null && it<0}
    private val peak=values.maxOfOrNull{kotlin.math.abs(it?:0.0)}?:0.0
    fun width(value:Double)=if(value==0.0)0 else Math.round(kotlin.math.abs(value)/peak*1000).toInt().coerceIn(1,1000)
}

private fun RemoteViews.amountBar(positive:Int,negative:Int,axis:Int,value:Double?,scale:MoneyScale){
    val visible=if(value==null)View.INVISIBLE else View.VISIBLE
    setViewVisibility(positive,visible)
    setViewVisibility(negative,if(scale.split)visible else View.GONE)
    setViewVisibility(axis,if(scale.split)visible else View.GONE)
    // Reset both halves because the launcher can reuse a row when paging.
    val width=scale.width(value?:0.0)
    setProgressBar(positive,1000,if(value!=null && value>0)width else 0,false)
    setProgressBar(negative,1000,if(value!=null && value<0)width else 0,false)
}

private val rowIds=intArrayOf(R.id.monthRow0,R.id.monthRow1,R.id.monthRow2,R.id.monthRow3,R.id.monthRow4,R.id.monthRow5,R.id.monthRow6)
private val monthFormat=DateTimeFormatter.ofPattern("LLLL yyyy",Locale.forLanguageTag("ru"))
private fun JSONObject?.money(key:String):String =
    promotionValue("sales",if(this==null||isNull(key))null else optDouble(key)/100)

internal fun financeMonthView(c:Context,db:JSONObject,previous:Boolean,id:Int,today:LocalDate):RemoteViews{
    val current=today.withDayOfMonth(1)
    val from=if(previous)current.minusMonths(1) else current
    val to=(if(previous)current else today).minusDays(1)
    val count=if(to<from)0 else to.dayOfMonth
    val section=if(previous)"financePrevious" else "financeCurrent"
    val d=db.optJSONObject(section)?.takeIf{it.optString("from")==from.toString() && it.optInt("taxRate")==4}?:JSONObject()
    val days=d.optJSONArray("rows")
    // Scale each series against the entire month, including off-screen pages.
    val monthRows=(1..count).map{day->
        days?.optJSONObject(day-1)?.takeIf{it.optString("date")==from.withDayOfMonth(day).toString()}
    }
    fun JSONObject?.amount(key:String)=this?.optDouble(key)?.takeIf{it.isFinite()}
    val netScale=MoneyScale(monthRows.map{it.amount("net")})
    val runScale=MoneyScale(monthRows.map{it.amount("running")})
    val valid=days!=null && days.length()==count && d.optString("to")==to.toString()
    val app=c.applicationContext as Workshop
    val connected=app.keys.wb.isNotBlank() || app.keys.client.isNotBlank()
    val feedback=WidgetFeedback.state(id)
    val loading=feedback.loading
    val type=if(previous)PreviousFinance::class.java else CurrentFinance::class.java
    val layout=if(previous)R.layout.preview_finance_previous else R.layout.preview_finance_current
    val view=RemoteViews(c.packageName,layout)
    val pages=(count+6)/7
    val prefs=c.pages()
    val monthKey="month-"+id
    if(prefs.getString(monthKey,null)!=from.toString())
        prefs.edit().putString(monthKey,from.toString()).putInt(id.toString(),0).apply()
    val offset=prefs.getInt(id.toString(),0).coerceIn(0,maxOf(0,pages-1))
    val end=count-7*offset
    val covered=d.optInt("covered")
    val status=widgetStatus(loading,connected,d.optLong("stamp"),true,d.optBoolean("partial"),
        d.optBoolean("failed"),d.optString("reason",""),feedback.start,feedback.problem,WidgetFeedback.writeFailed)
    with(view){
        setTextViewText(R.id.title,from.format(monthFormat).replaceFirstChar{it.uppercase()})
        setTextViewText(R.id.market,when{
            app.keys.wb.isBlank()&&app.keys.client.isNotBlank()->"Ozon"
            app.keys.wb.isNotBlank()&&app.keys.client.isBlank()->"WB"
            else->"WB + Ozon"
        })
        setTextViewText(R.id.fresh,when{
            loading||!connected||WidgetFeedback.writeFailed->status
            count==0->"Первый итог завтра"
            !valid && feedback.problem.isBlank()->"Ждём данные"
            else->status
        })
        setTextViewText(R.id.monthCoverage,when{
            count==0->"Нет полных дней"
            !valid||covered<count->"Дней учтено · $covered / $count"
            previous->"Итого за месяц"
            else->"Итого по "+to.format(DateTimeFormatter.ofPattern("dd.MM"))
        })
        val loss=count>0 && d.optLong("subtotal")<0
        val totalInk=if(loss)0xff703f59.toInt() else 0xffedf2ff.toInt()
        setInt(R.id.financeTotal,"setBackgroundResource",if(loss)R.drawable.badge_month_loss else R.drawable.badge_2)
        setTextColor(R.id.monthCoverage,totalInk)
        setTextColor(R.id.monthTotal,totalInk)
        setTextViewText(R.id.monthTotal,if(count==0)"—" else d.money("subtotal"))
        setTextViewText(R.id.monthPage,if(pages==0)"—" else "${pages-offset} / $pages")
        for(j in 0..6){
            val day=end-6+j
            val row=monthRows.getOrNull(day-1)
            amountBar(netBar[j],netLoss[j],netAxis[j],row.amount("net"),netScale)
            amountBar(runBar[j],runLoss[j],runAxis[j],row.amount("running"),runScale)
            setViewVisibility(rowIds[j],if(day>0)View.VISIBLE else View.INVISIBLE)
            setTextViewText(dayCells[j],if(day>0)day.toString() else "")
            setTextViewText(netCells[j],row.money("net"))
            setTextColor(netCells[j],if((row?.optLong("net")?:0)<0)0xff874e69.toInt() else 0xff48649b.toInt())
            setTextViewText(runCells[j],row.money("running"))
            setTextColor(runCells[j],if((row?.optLong("running")?:0)<0)0xff874e69.toInt() else 0xff48649b.toInt())
        }
        fun arrow(cell:Int,action:String,enabled:Boolean){
            val intent=Intent(c,type).setAction(action).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id)
            setTextColor(cell,if(!enabled)0xff8092b6.toInt() else 0xff48649b.toInt())
            setBoolean(cell,"setEnabled",enabled)
            setOnClickPendingIntent(cell,PendingIntent.getBroadcast(c,id,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        }
        arrow(R.id.monthOlder,OLDER,offset+1<pages)
        arrow(R.id.monthNewer,NEWER,offset>0)
        setViewVisibility(R.id.loading,if(loading)View.VISIBLE else View.GONE)
        setViewVisibility(R.id.refresh,if(loading)View.GONE else View.VISIBLE)
        setOnClickPendingIntent(R.id.refresh,refreshAction(c,type,id))
        if(count>0)setOnClickPendingIntent(R.id.card,PendingIntent.getActivity(c,id,
            Intent(c,MainActivity::class.java).setAction("workshop."+section),PendingIntent.FLAG_IMMUTABLE))
        else setOnClickPendingIntent(R.id.card,null)
    }
    return view
}
