package ru.tpskym.workshop

import java.security.MessageDigest
import org.junit.Assert.*
import org.junit.Test

class LiveSummaryTest {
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
}
