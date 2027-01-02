package ru.tpskym.workshop

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

internal fun widgetStatus(
    loading:Boolean, connected:Boolean, stamp:Long, current:Boolean, partial:Boolean,
    failed:Boolean, reason:String, manual:Long, problem:String, writeFailed:Boolean=false, showAge:Boolean=false
):String {
    if(loading)return "Обновляем…"
    if(!connected)return "Нет подключения API"
    if(writeFailed)return "Ошибка записи"
    val time=DateTimeFormatter.ofPattern(if(current)"HH:mm" else "dd.MM HH:mm")
        .withZone(ZoneId.of("Europe/Moscow")).format(Instant.ofEpochMilli(stamp))
    fun issue(label:String)=if(showAge && stamp>0 && !Regex("""\d{2}:\d{2}""").containsMatchIn(label))"$label · $time" else label
    if(problem.isNotEmpty() && stamp<manual)return issue(problem)
    if(showAge && reason.isNotBlank())return issue(reason)
    if(reason=="WB · нет отчёта"||reason.startsWith("Сверить возврат ")||reason.startsWith("Архив · возврат "))return reason
    if(reason.isNotBlank())return if(failed)reason else "Частично · $reason"
    if(stamp==0L)return "Ожидаем данные"
    return when{
        !current->"Данные за $time МСК"
        partial->"Частично · $time МСК"
        stamp<manual->"Данные на $time МСК"
        else->"Обновлено в $time МСК"
    }
}
