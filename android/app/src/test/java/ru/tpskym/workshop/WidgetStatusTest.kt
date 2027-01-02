package ru.tpskym.workshop

import org.junit.Test
import org.junit.Assert.assertEquals

class WidgetStatusTest {
    @Test fun liveProblemShowsSavedTime(){
        fun stamp(problem:String,reason:String="",at:Long=60000L)=
            widgetStatus(false,true,at,true,true,false,reason,120000L,problem,showAge=true)
        assertEquals("Нет сети · 03:01",stamp("Нет сети"))
        assertEquals("Таймаут · 03:01",stamp("Таймаут"))
        assertEquals("Нет связи · 03:01",stamp("","Нет связи · 03:01"))
        assertEquals("Нет сети",stamp("Нет сети",at=0L))
    }
    private fun text(stamp:Long=60000L, partial:Boolean=false, failed:Boolean=false, reason:String="",
        manual:Long=30000L, problem:String="",loading:Boolean=false,connected:Boolean=true) =
        widgetStatus(loading,connected,stamp,true,partial,failed,reason,manual,problem)

    @Test fun financeAndRefundLabelsFit(){
        for(reason in listOf("WB · нет отчёта","Сверить возврат 12.02","Архив · возврат 07.01")){
            assertEquals(reason,text(partial=true,reason=reason))
            assertEquals("Обновляем…",text(partial=true,reason=reason,loading=true))
            assertEquals("Нет сети",text(stamp=1,partial=true,reason=reason,problem="Нет сети"))
        }
    }
    @Test fun oneSourceLimited(){
        assertEquals("Частично · WB · лимит",text(partial=true,reason="WB · лимит"))
        assertEquals("Ozon · нет доступа",text(1,true,true,"Ozon · нет доступа"))
        assertEquals("Частично · 03:01 МСК",text(partial=true))
    }
    @Test fun recoversFromOffline(){
        assertEquals("Обновляем…",text(loading=true))
        assertEquals("Нет сети",text(stamp=1,problem="Нет сети"))
        assertEquals("Обновлено в 03:01 МСК",text(problem="Нет сети"))
        assertEquals("Данные на 03:00 МСК",text(stamp=1))
        assertEquals("Нет подключения API",text(connected=false))
    }
    @Test fun manualBuyoutDeadlineIncludesQueueTime(){
        assertEquals(20000L,widgetRemaining(10,10))
        assertEquals(1L,widgetRemaining(10,20009))
        assertEquals(0L,widgetRemaining(10,20010))
        assertEquals(0L,widgetRemaining(10,420010))
        assertEquals(0L,widgetRemaining(10,1))
    }
    @Test fun independentFeedback(){
        try{
            check(WidgetFeedback.begin(13,"a",40000,100))
            check(!WidgetFeedback.begin(13,"duplicate",40100,110))
            check(!WidgetFeedback.state(14).loading)
            check(WidgetFeedback.begin(14,"b",41000,120))
            check(WidgetFeedback.finish(13,"a","Нет сети"))
            check(WidgetFeedback.state(14).loading)
            check(WidgetFeedback.state(14).problem.isEmpty())
            WidgetFeedback.recovered(13,"a")
            check(WidgetFeedback.state(13).problem.isEmpty())
            check(WidgetFeedback.begin(13,"c",42000,140))
            check(!WidgetFeedback.finish(13,"a","Таймаут"))
            check(WidgetFeedback.state(13).loading)
            WidgetFeedback.remove(14)
            check(!WidgetFeedback.state(14).loading)
            assertEquals("Ошибка записи",widgetStatus(false,true,1,true,false,false,"",1,"",true))
        }finally{WidgetFeedback.reset()}
    }
    @Test fun pushBusyWorkerJoinsTheTapEvenAfterCompletion(){
        try{
            val run=ReportRun(scope="buyouts",priorityRead=true)
            check(WidgetFeedback.begin(4,"tap",10,10,run))
            check(!WidgetFeedback.begin(4,"duplicate",11,11))
            check(WidgetFeedback.direct(4,"tap")===run)
            check(WidgetFeedback.direct(5,"tap")==null)
            run.finish(65)
            check(WidgetFeedback.finish(4,"tap",""))
            val late=checkNotNull(WidgetFeedback.direct(4,"tap"))
            assertEquals(0L,late.done.count)
            assertEquals(65,late.retrySeconds)
            check(WidgetFeedback.begin(4,"next",12,12,ReportRun()))
            check(WidgetFeedback.direct(4,"tap")==null)
            WidgetFeedback.reset()
            check(WidgetFeedback.direct(4,"next")==null)
        }finally{WidgetFeedback.reset()}
    }
    @Test fun eachProviderRequestsOnlyItsSource(){
        assertEquals("ads sales wb ozon sales wb ozon sales wb ozon today cart combined ads finance current previous buyouts",
            (0..17).joinToString(" "){widgetScope(it)})
    }

    @Test fun orderChartsUseTheManualDeadline(){
        assertEquals((1..10).toList()+17,(0..17).filter{priorityWidget(widgetScope(it))})
        assertEquals(0L,widgetRemaining(1L,300001L))
    }
    @Test fun manualOrdersCannotCompleteBuyoutsOrANewerRequest(){
        val jobs=WidgetRequests()
        val expired=jobs.begin("sales")!!
        val buyouts=jobs.begin("buyouts")!!
        val wb=jobs.begin("wb")!!
        assertEquals(null,jobs.begin("sales"))
        assertEquals(null,jobs.complete("sales"))
        jobs.forget("sales")
        val fresh=jobs.begin("sales")!!
        assertEquals(null,jobs.complete(expired))
        assertEquals("wb",jobs.complete(wb))
        assertEquals("sales",jobs.complete(fresh))
        assertEquals(true,jobs.active())
        assertEquals("buyouts",jobs.complete(buyouts))
        assertEquals(false,jobs.active())
    }
}
