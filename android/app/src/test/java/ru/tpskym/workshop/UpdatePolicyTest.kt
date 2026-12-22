package ru.tpskym.workshop

import org.junit.Test
import org.junit.Assert.*
import java.net.SocketTimeoutException
import java.net.UnknownHostException

class UpdatePolicyTest {
    private val hash="a".repeat(64)
    private val current=10310L
    private val link="$releasePage/tag/android-v1.3.11"
    private val notes="<p>SHA-256 <code>$hash</code></p>"
    private val title="Мастерская для Android 1.3.11"

    @Test fun offlineRetry(){
        val cached=requireNotNull(UpdatePolicy.release("android-v1.3.11",hash,current))
        assertEquals(cached,UpdatePolicy.retry(true,cached){error("No network on retry")})
        assertEquals(cached,UpdatePolicy.retry(true,null){cached})
        val newer=UpdatePolicy.release("android-v1.3.12",hash,current)
        assertEquals(newer,UpdatePolicy.retry(false,cached){newer})
        assertEquals(newer,UpdatePolicy.retry(true,cached,newer){error("Known target")})
        assertEquals(newer,UpdatePolicy.retry(true,null,newer){error("Known target")})
    }
    @Test fun validOnly(){
        val release=requireNotNull(UpdatePolicy.feedEntry(link,title,notes,current))
        assertEquals(10311L,release.code)
        assertEquals("$releasePage/download/android-v1.3.11/workshop-android-1.3.11.apk",release.url)
        assertNull(UpdatePolicy.feedEntry(link+"-rc",title,notes,current))
        assertNull(UpdatePolicy.feedEntry(link,"other",notes,current))
        assertNull(UpdatePolicy.feedEntry(link,title,notes,10311))
        assertNull(UpdatePolicy.feedEntry(link,title,notes.replace(hash,"ab"),current))
        assertNull(UpdatePolicy.feedEntry(link.replace(repo,"example/other"),title,notes,current))
    }
    @Test fun errors(){
        assertTrue(UpdatePolicy.failure("Проверка",SocketTimeoutException()).contains("вовремя"))
        assertTrue(UpdatePolicy.failure("Загрузка",HttpFailure(403)).contains("403"))
        assertTrue(UpdatePolicy.failure("Проверка",UnknownHostException()).contains("DNS"))
        assertTrue(UpdatePolicy.failure("Проверка",InvalidApk()).contains("подпись"))
    }
}
