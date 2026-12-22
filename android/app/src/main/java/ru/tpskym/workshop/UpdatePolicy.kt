package ru.tpskym.workshop

import java.io.IOException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

internal const val repo="tpskym/wb-cost-pwa"
internal const val releasePage="https://github.com/$repo/releases"
internal data class Release(val version:String,val code:Long,val sha:String) {
    val filename get()="workshop-android-$version.apk"
    val url get()="$releasePage/download/android-v$version/$filename"
}

internal object UpdatePolicy {
    private val digest=Regex("[0-9a-f]{64}")
    fun release(tag:String,sha:String,installed:Long):Release? {
        val code=Versions.code(tag)?:return null
        if(code<=installed || !digest.matches(sha))return null
        return Release(tag.removePrefix("android-v"),code,sha)
    }

    // Only the repository's published Android releases use this exact title
    // and a SHA-256 in the release notes. Never take a download URL from XML.
    fun feedEntry(link:String,title:String,notes:String,installed:Long):Release? {
        val prefix="$releasePage/tag/"
        if(!link.startsWith(prefix))return null
        val tag=link.removePrefix(prefix)
        val hash=Regex("""SHA-256\s+<code>([0-9a-f]{64})</code>""").find(notes)?.groupValues?.get(1)?:return null
        return release(tag,hash,installed)?.takeIf{title=="Мастерская для Android "+it.version}
    }

    fun retry(manual:Boolean,cached:Release?,requested:Release?=null,lookup:()->Release?):Release? =
        if(manual)requested?:cached?:lookup() else lookup()

    fun failure(stage:String,error:Exception):String {
        val reason=when(error){
            is HttpFailure->when(error.code){
                429->"GitHub временно ограничил запросы. Повторите позже."
                else->"GitHub вернул HTTP ${error.code}."
            }
            is SocketTimeoutException->"Сервер не ответил вовремя. Повторите попытку."
            is UnknownHostException->"Не удалось найти сервер. Проверьте сеть и DNS."
            is SSLException->"Не удалось подтвердить защищённое соединение."
            is SecurityException->"Android не разрешил установку. Проверьте разрешение для «Мастерской»."
            is InvalidApk->"Файл, версия или подпись не совпадают. Скачайте обновление заново."
            is IOException->"Проверьте соединение и свободное место."
            else->"Повторите попытку или откройте релизы GitHub."
        }
        return "$stage. $reason"
    }
}
internal class HttpFailure(val code:Int):IOException()
internal class InvalidApk:Exception()
