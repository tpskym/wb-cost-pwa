package ru.tpskym.workshop

import java.text.NumberFormat
import java.util.Locale

internal val promotionFields=listOf("views","clicks","expense","sales","cart","orders","modelOrders","ratio")

internal fun promotionValue(field:String,value:Double?):String {
    if(value==null || !value.isFinite())return "—"
    val formatter=NumberFormat.getNumberInstance(Locale.forLanguageTag("ru-RU")).apply {
        maximumFractionDigits=2
    }
    val suffix=when(field){
        "expense","sales" -> " ₽"
        "ratio" -> "%"
        else -> ""
    }
    return formatter.format(value)+suffix
}
