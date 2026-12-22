package ru.tpskym.workshop

import java.net.URL

// No marketplace credentials or unrestricted redirects on the image connection.
internal fun orderImageUrl(address:String,base:URL?=null):URL {
    val url=URL(base,address)
    require(url.protocol=="https" && url.userInfo==null && url.port==-1 &&
        listOf("ozone.ru","wbbasket.ru","wbstatic.net","wb.ru","wildberries.ru").any{
            url.host.endsWith(".$it",ignoreCase=true)
        })
    return url
}

internal fun orderSampleSize(width:Int,height:Int):Int {
    require(width in 1..32768 && height in 1..32768)
    var sample=1
    while(maxOf(width,height)/sample>640)sample*=2
    return sample
}
