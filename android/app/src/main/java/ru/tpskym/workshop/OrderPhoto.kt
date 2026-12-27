package ru.tpskym.workshop

import java.net.URL

// No marketplace credentials or unrestricted redirects on the image connection.
internal fun orderImageUrl(address:String,base:URL?=null):URL {
    val url=URL(base,address)
    require(url.protocol=="https" && url.userInfo==null && url.port==-1 &&
        !url.host.substringBefore('.').contains("api",ignoreCase=true) &&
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


// Streaming read avoids deserializing order, finance and stock history on cold start.
internal fun cataloguePhotos(dir:java.io.File,sku:String,market:String):List<String>{
    if(sku.isBlank())return emptyList()
    return runCatching{
        val file=java.io.File(dir,"reports.json")
        android.util.JsonReader(file.bufferedReader()).use { reader->
            reader.beginObject()
            while(reader.hasNext()){
                if(reader.nextName()!="products"){reader.skipValue();continue}
                reader.beginArray()
                while(reader.hasNext()){
                    if(Thread.currentThread().isInterrupted)return emptyList()
                    reader.beginObject()
                    var article=""
                    var image=""
                    val urls=mutableListOf<String>()
                    while(reader.hasNext()){
                        val field=reader.nextName()
                        val type=reader.peek()
                        when{
                            field=="sku" && type==android.util.JsonToken.STRING->article=reader.nextString()
                            field=="imageUrl" && type==android.util.JsonToken.STRING->image=reader.nextString()
                            field=="photos" && type==android.util.JsonToken.BEGIN_OBJECT->{
                                reader.beginObject()
                                while(reader.hasNext()){
                                    if(reader.nextName()==market && reader.peek()==android.util.JsonToken.BEGIN_ARRAY){
                                        reader.beginArray()
                                        while(reader.hasNext()){
                                            if(reader.peek()==android.util.JsonToken.STRING && urls.size<4)urls.add(reader.nextString())
                                            else reader.skipValue()
                                        }
                                        reader.endArray()
                                    }else reader.skipValue()
                                }
                                reader.endObject()
                            }
                            else->reader.skipValue()
                        }
                    }
                    reader.endObject()
                    if(article==sku)return (urls+image).filter{it.startsWith("https://")}.distinct()
                }
                break
            }
            emptyList<String>()
        }
    }.getOrDefault(emptyList())
}
