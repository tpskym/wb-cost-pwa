package ru.tpskym.workshop

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

internal fun widgetStatus(
    loading:Boolean, connected:Boolean, stamp:Long, current:Boolean, partial:Boolean,
    failed:Boolean, reason:String, manual:Long, problem:String, writeFailed:Boolean=false
):String {
    if(loading)return "Обновляем…"
    if(!connected)return "Нет подключения API"
    if(writeFailed)return "Ошибка записи"
    if(problem.isNotEmpty() && stamp<manual)return problem
    if(reason=="WB · нет отчёта"||reason.startsWith("Сверить возврат ")||reason.startsWith("Архив · возврат "))return reason
    if(reason.isNotBlank())return if(failed)reason else "Частично · $reason"
    if(stamp==0L)return "Ожидаем данные"
    val time=DateTimeFormatter.ofPattern(if(current)"HH:mm" else "dd.MM HH:mm")
        .withZone(ZoneId.of("Europe/Moscow")).format(Instant.ofEpochMilli(stamp))
    return when{
        !current->"Данные за $time МСК"
        partial->"Частично · $time МСК"
        stamp<manual->"Данные на $time МСК"
        else->"Обновлено в $time МСК"
    }
}
