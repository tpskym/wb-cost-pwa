package ru.tpskym.workshop

import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLConnection
import java.net.URLStreamHandler
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicInteger
import android.content.Intent
import android.content.pm.PackageInstaller

// Emulator only. The fixture is a higher-version, debug-signed package without code.
internal fun NoticeCheck.checkUpdateRetry(app:Workshop) {
    check(app.packageName=="ru.tpskym.workshop.debug")
    check(!app.packageManager.canRequestPackageInstalls()){"Use a test emulator without install permission"}
    val fixtureFile=File(app.cacheDir,"candidate.apk")
    val fixture=fixtureFile.readBytes()
    val hash=MessageDigest.getInstance("SHA-256").digest(fixture).joinToString(""){"%02x".format(it)}
    val candidate=requireNotNull(app.packageManager.getPackageArchiveInfo(fixtureFile.path,0))
    check(candidate.longVersionCode>BuildConfig.VERSION_CODE){"Regenerate candidate.apk with a newer version"}
    val version=requireNotNull(candidate.versionName)
    val xml="""<feed xmlns="http://www.w3.org/2005/Atom"><title>Release notes</title><entry>
        <link rel="alternate" href="https://github.com/tpskym/wb-cost-pwa/releases/tag/android-v$version"/>
        <title>Мастерская для Android $version</title>
        <content type="html">SHA-256 &lt;code&gt;$hash&lt;/code&gt;</content>
        </entry></feed>""".toByteArray()
    val requests=AtomicInteger()
    URL.setURLStreamHandlerFactory{protocol->
        if(protocol!="https")null else object:URLStreamHandler(){
            override fun openConnection(url:URL):URLConnection=object:HttpURLConnection(url){
                override fun connect(){}
                override fun disconnect(){}
                override fun usingProxy()=false
                override fun getResponseCode():Int {
                    requests.incrementAndGet()
                    return if(url.host=="api.github.com")429 else 200
                }
                override fun getInputStream()=when{
                    url.path.endsWith(".atom")->xml.inputStream()
                    url.path.endsWith(".apk")->fixture.inputStream()
                    else->error("unexpected path")
                }
                override fun getContentLengthLong()=fixture.size.toLong()
            }
        }
    }
    val store=app.getSharedPreferences("updates",0)
    store.edit().clear().commit()
    val cache=File(app.cacheDir,"update.apk")
    check(Updates.run(app))
    waitForIdleSync()
    check(cache.readBytes().contentEquals(fixture))
    val target=requireNotNull(Updates.available)
    check(target.sha==hash && target.version==version)
    store.edit().putInt("session",12345).putString("installVersion",version).putBoolean("waiting",true).commit()
    Updates.result(app,PackageInstaller.STATUS_FAILURE_ABORTED,Intent("workshop.install.12345"))
    waitForIdleSync()
    check(store.getString("declined",null)==version && !store.contains("session"))
    check(Updates.message.contains("отменена"))
    val before=requests.get()
    check(Updates.run(app,true,target))
    waitForIdleSync()
    check(Updates.message.contains("Разрешите установку"))
    check(requests.get()==before)
    cache.writeText("bad")
    check(Updates.run(app,true,target))
    check(requests.get()>before && cache.readBytes().contentEquals(fixture))
}
