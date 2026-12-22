package ru.tpskym.workshop

import org.junit.Assert.*
import org.junit.Test

class OrderPhotoTest {
    @Test fun allowedRedirectsOnly(){
        val url=orderImageUrl("https://cdn1.ozone.ru/multimedia/p.jpg")
        assertEquals("https://cdn1.ozone.ru/q.jpg",orderImageUrl("/q.jpg",url).toString())
        assertEquals("basket-02.wbbasket.ru",orderImageUrl("https://basket-02.wbbasket.ru/1.webp").host)
        for(value in listOf("//other.invalid/a","https://cdn1.ozone.ru.other.invalid/",
                "https://user@a.wb.ru/p","http://a.wb.ru/p","https://a.wb.ru:8000/p")){
            assertTrue(runCatching{orderImageUrl(value,url)}.isFailure)
        }
    }
    @Test fun sampleSizeAlwaysStartsAtOne(){
        assertEquals(1,orderSampleSize(246,328))
        assertEquals(2,orderSampleSize(900,1200))
        assertEquals(8,orderSampleSize(3000,4000))
        assertTrue(runCatching{orderSampleSize(-1,0)}.isFailure)
    }
}
