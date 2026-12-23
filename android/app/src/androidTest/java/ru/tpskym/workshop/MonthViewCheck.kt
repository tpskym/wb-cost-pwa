package ru.tpskym.workshop

import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate

internal fun checkMonthViews(app:Workshop){
    val today=LocalDate.of(2028,1,1)
    val db=JSONObject()
    val days=JSONArray()
    for(i in 1..31)days.put(JSONObject().put("date",today.minusDays(32L-i)).put("net",100).put("running",100*i))
    db.put("financePrevious",JSONObject().put("taxRate",4).put("from","2027-12-01").put("to","2027-12-31").put("rows",days).put("covered",31).put("subtotal",3100))
    val prefs=app.getSharedPreferences("finance-pages",0)
    val host=FrameLayout(app)
    val id=34567
    // A previous instrumentation run may have been killed between page changes.
    check(prefs.edit().remove("month-"+id).remove(id.toString()).commit())
    fun render(date:LocalDate=today,previous:Boolean=true)=financeMonthView(app,db,previous,id,date).apply(app,host)
    fun View.label(key:Int)=findViewById<TextView>(key).text.toString()
    val initial=render()
    check(initial.label(R.id.monthTotal)=="31 ₽" && initial.label(R.id.monthRun6)=="31 ₽"){
        "total="+initial.label(R.id.monthTotal)+" running="+initial.label(R.id.monthRun6)+" page="+initial.label(R.id.monthPage)
    }
    check(initial.label(R.id.monthPage)=="5 / 5" && initial.label(R.id.monthDay0)=="25")
    check(!initial.findViewById<View>(R.id.monthNewer).isEnabled)
    fun View.bar(key:Int)=findViewById<android.widget.ProgressBar>(key)
    check(initial.bar(R.id.monthRunBar6).progress==1000)
    check(initial.bar(R.id.monthRunBar0).progress==806)
    check(initial.findViewById<View>(R.id.monthNetAxis6).visibility==View.GONE)
    check(initial.bar(R.id.monthRunLoss6).visibility==View.GONE)
    days.getJSONObject(0).put("net",-400)
    val split=render()
    check(split.findViewById<View>(R.id.monthNetAxis6).visibility==View.VISIBLE)
    check(split.findViewById<View>(R.id.monthRunAxis6).visibility==View.GONE)
    check(split.bar(R.id.monthNetLoss6).progress==0)
    days.getJSONObject(30).put("running",-50)
    val mixed=render()
    check(mixed.bar(R.id.monthRunLoss6).progress>0 && mixed.bar(R.id.monthRunBar6).progress==0)
    check(mixed.bar(R.id.monthNetBar6).progress>0 && mixed.label(R.id.monthRun6).startsWith("-"))
    days.getJSONObject(28).put("net",-100)
    check(render().bar(R.id.monthNetLoss4).progress==250 && mixed.bar(R.id.monthRunBar4).progress>0)
    days.getJSONObject(29).put("net",0)
    days.getJSONObject(30).put("net",-200).put("running",-50)
    val changed=render()
    check(changed.bar(R.id.monthNetBar0).progress==250)
    check(changed.bar(R.id.monthNetBar5).progress==0)
    check(changed.bar(R.id.monthNetLoss6).visibility==View.VISIBLE && changed.bar(R.id.monthNetLoss6).progress==500)
    check(changed.bar(R.id.monthNetBar6).progress==0 && changed.bar(R.id.monthRunLoss6).visibility==View.VISIBLE)
    days.getJSONObject(30).put("net",JSONObject.NULL).remove("running")
    val missing=render()
    check(missing.bar(R.id.monthNetBar6).visibility==View.INVISIBLE && missing.bar(R.id.monthRunBar6).visibility==View.INVISIBLE)
    for(i in listOf(0,28,29,30))days.getJSONObject(i).put("net",100).put("running",100*(i+1))
    val all=mutableListOf<Int>()
    for(offset in 4 downTo 0){
        prefs.edit().putInt(id.toString(),offset).apply()
        val v=render()
        for(cell in listOf(R.id.monthDay0,R.id.monthDay1,R.id.monthDay2,R.id.monthDay3,R.id.monthDay4,R.id.monthDay5,R.id.monthDay6)){
            v.label(cell).toIntOrNull()?.let{all.add(it)}
        }
        check(v.label(R.id.monthTotal)=="31 ₽")
    }
    check(all==(1..31).toList())
    db.getJSONObject("financePrevious").remove("taxRate")
    check(render().label(R.id.monthTotal)=="—")
    val empty=render(previous=false)
    check(empty.label(R.id.monthTotal)=="—" && empty.label(R.id.monthPage)=="—")
    val leap=render(LocalDate.of(2028,3,1))
    check(leap.label(R.id.monthDay6)=="29" && leap.label(R.id.monthRun6)=="—")
    val next=render(today.plusDays(2),false)
    check(next.label(R.id.monthDay6)=="2" && next.label(R.id.monthNet6)=="—")
}
