package ru.tpskym.workshop

import java.security.MessageDigest
import org.junit.Assert.*
import org.junit.Test

class LiveSummaryTest {
    @Test fun moscowMidnightAndNightDelay(){
        val at=java.time.Instant.parse("2026-12-27T20:59:00Z").toEpochMilli()
        assertEquals("27.12.2026 23:59",serverTime(at))
        assertEquals("28.12.2026 00:00",serverTime(at+60000))
        assertEquals("нет данных",serverTime(0))
        assertFalse(serverLate(at,at+20*60000))
        assertTrue(serverLate(at,at+20*60000+1))
        assertFalse(serverLate(0,at))
    }
    @Test fun noCredentialsInUrl(){
        val url="https://firestore.googleapis.com/v1/projects/masterskaya-513511/databases/(default)/documents/live/"+"a".repeat(64)
        assertTrue(liveReadAllowed(url,"GET",""))
        assertFalse(liveReadAllowed(url,"POST",""))
        assertFalse(liveReadAllowed(url,"GET","{}"))
        for(bad in listOf(url+"?foo=bar",url+"#bar",url+"/",url.dropLast(1),url.replace("https:","http:"),
            url.replace("live/","other/"),url.replace(".com",".com.invalid"),url.replace("513511","513512"))){
            assertFalse(liveReadAllowed(bad,"GET",""))
        }
    }
    @Test fun sameCredentialsSameAccount(){
        val bytes="workshop:live:v1\nexample\n17\ndemo".toByteArray()
        val expected=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}
        assertEquals("",liveKeyFor(Keys()))
        assertEquals("",liveKeyFor(Keys(adsId="17",adsSecret="example")))
        assertEquals(expected,liveKeyFor(Keys(wb=" example ",client="17",ozon="demo")))
        assertNotEquals(expected,liveKeyFor(Keys(wb="example",client="18",ozon="demo")))
    }
    @Test fun noWritesOrMarketplaceConnections(){
        val base="https://firestore.googleapis.com/v1/projects/masterskaya-513511/databases/(default)/documents"
        val id="a".repeat(64)
        for(url in listOf("$base:commit","$base/inbox/$id","$base/live/$id?updateMask.fieldPaths=q2")){
            for(method in listOf("GET","POST","PATCH","DELETE"))assertFalse(liveReadAllowed(url,method,""))
        }
        for(url in listOf("https://api-seller.ozon.ru/v1/seller/info","https://api-performance.ozon.ru/api/client/token",
            "https://marketplace-api.wildberries.ru/api/v3/orders","https://statistics-api.wildberries.ru/api/v1/supplier/sales")){
            assertFalse(liveReadAllowed(url,"GET",""))
            assertFalse(liveReadAllowed(url,"POST","{}"))
            assertTrue(runCatching{orderImageUrl(url)}.isFailure)
        }
    }
}
