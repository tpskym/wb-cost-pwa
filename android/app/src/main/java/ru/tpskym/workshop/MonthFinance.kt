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
        setInt(R.id.financeTotal,"setBackgroundResource",if(count>0 && d.optLong("subtotal")<0)R.drawable.badge_loss else R.drawable.badge_4)
        setTextViewText(R.id.monthTotal,if(count==0)"—" else d.money("subtotal"))
        setTextViewText(R.id.monthPage,if(pages==0)"—" else "${pages-offset} / $pages")
        for(j in 0..6){
            val day=end-6+j
            val row=days?.optJSONObject(day-1)?.takeIf{day>0 && it.optString("date")==from.withDayOfMonth(day).toString()}
            setViewVisibility(rowIds[j],if(day>0)View.VISIBLE else View.INVISIBLE)
            setTextViewText(dayCells[j],if(day>0)day.toString() else "")
            setTextViewText(netCells[j],row.money("net"))
            setTextColor(netCells[j],if((row?.optLong("net")?:0)<0)0xffa42e33.toInt() else 0xff674b26.toInt())
            setTextViewText(runCells[j],row.money("running"))
            setTextColor(runCells[j],if((row?.optLong("running")?:0)<0)0xffa42e33.toInt() else 0xff79521e.toInt())
        }
        fun arrow(cell:Int,action:String,enabled:Boolean){
            val intent=Intent(c,type).setAction(action).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID,id)
            setTextColor(cell,if(!enabled)0xff99876e.toInt() else 0xff79521e.toInt())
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
