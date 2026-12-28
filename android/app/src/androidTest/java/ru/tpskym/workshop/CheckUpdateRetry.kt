package ru.tpskym.workshop

import android.app.Notification
import android.app.NotificationManager
import android.view.accessibility.AccessibilityNodeInfo
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLConnection
import java.net.URLStreamHandler
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicInteger
import android.content.Intent
import android.content.pm.PackageInstaller

private class SlowApk(val fail:Boolean) {
    val paused=CountDownLatch(1)
    val resume=CountDownLatch(1)
    fun stream(bytes:ByteArray)=object:ByteArrayInputStream(bytes){
        override fun read(dst:ByteArray,offset:Int,length:Int):Int{
            val remaining=(bytes.size+1)/2-pos
            if(remaining>0){
                if(remaining<=length&&pos>0)Thread.sleep(600)
                return super.read(dst,offset,minOf(length,remaining))
            }
            paused.countDown()
            if(!resume.await(25,TimeUnit.SECONDS)||fail)throw IOException("synthetic disconnect")
            return super.read(dst,offset,length)
        }
    }
}

private fun NoticeCheck.checkDownloadUi(app:Workshop,notice:Notification){
    fun capture(name:String){
        val shot=checkNotNull(uiAutomation.takeScreenshot())
        File(app.cacheDir,"$name.png").outputStream().use{out->shot.compress(android.graphics.Bitmap.CompressFormat.PNG,100,out)}
        shot.recycle()
    }
    fun shell(command:String){
        android.os.ParcelFileDescriptor.AutoCloseInputStream(uiAutomation.executeShellCommand(command)).use{it.readBytes()}
        Thread.sleep(650)
    }
    fun find(node:AccessibilityNodeInfo):AccessibilityNodeInfo?{
        if(node.text?.toString()=="Скачивание…")return node
        for(i in 0 until node.childCount)node.getChild(i)?.let{child->find(child)?.let{return it}}
        return null
    }
    startActivitySync(Intent(app,MainActivity::class.java).setAction("workshop.settings").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    Thread.sleep(1200)
    notice.contentIntent.send()
    Thread.sleep(1200)
    capture("updateButton")
    var node=uiAutomation.rootInActiveWindow?.let(::find)
    check(node!=null){"No download button"}
    while(node!=null&&node.isEnabled)node=node.parent
    check(node!=null){"Download button is enabled"}
    try{
        shell("cmd statusbar expand-notifications")
        capture("updateShade")
    }finally{shell("cmd statusbar collapse")}
}

// Emulator only. The fixture is a higher-version, debug-signed package without code.
internal fun NoticeCheck.checkUpdateRetry(app:Workshop,blocked:Boolean) {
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
    val downloads=AtomicInteger()
    val slow=java.util.concurrent.atomic.AtomicReference<SlowApk?>()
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
                    url.path.endsWith(".apk")->{
                        downloads.incrementAndGet()
                        slow.get()?.stream(fixture)?:fixture.inputStream()
                    }
                    else->error("unexpected path")
                }
                override fun getContentLengthLong()=if(slow.get()?.fail==true)-1L else fixture.size.toLong()
            }
        }
    }
    val store=app.getSharedPreferences("updates",0)
    store.edit().clear().commit()
    val cache=File(app.cacheDir,"update.apk")
    val manager=app.getSystemService(NotificationManager::class.java)
    check(manager.areNotificationsEnabled()!=blocked)
    manager.cancel(77)
    manager.cancel(78)
    fun notification(id:Int)=manager.activeNotifications.firstOrNull{it.id==id}?.notification
    fun transfer(target:Release?){
        val fail=target!=null
        val gate=SlowApk(fail)
        slow.set(gate)
        val count=downloads.get()
        val task=FutureTask{Updates.run(app,fail,target)}
        Thread(task).start()
        try{
            check(gate.paused.await(8,TimeUnit.SECONDS)){"No synthetic transfer"}
            Thread.sleep(450)
            val state=checkNotNull(Updates.progress)
            check(Updates.active&&Updates.busy.get()&&state.received==(fixture.size+1)/2L)
            if(fail)check(state.percent==null&&state.total<=0L)
            else check(state.percent==50&&state.total==fixture.size.toLong())
            if(blocked)check(notification(78)==null)
            else{
                val notice=checkNotNull(notification(78)){"No progress notification"}
                val extras=notice.extras
                check(extras.getBoolean(Notification.EXTRA_PROGRESS_INDETERMINATE)==fail)
                if(!fail)check(extras.getInt(Notification.EXTRA_PROGRESS_MAX)==100&&extras.getInt(Notification.EXTRA_PROGRESS)==50)
                if(!fail)checkDownloadUi(app,notice)
            }
            repeat(3){check(!Updates.check(app,true))}
            val duplicate=FutureTask{Updates.run(app,true,target)}
            Thread(duplicate).start()
            check(duplicate.get(2,TimeUnit.SECONDS)&&downloads.get()==count+1)
        }finally{gate.resume.countDown()}
        check(task.get(8,TimeUnit.SECONDS)==!fail)
        slow.set(null)
        waitForIdleSync()
        Thread.sleep(500)
        check(!Updates.busy.get()&&!Updates.active&&Updates.progress==null)
        check(notification(78)==null&&!File(app.cacheDir,"update-part.apk").exists())
        check(downloads.get()==count+1)
        if(blocked)check(notification(77)==null)
        else{
            val text=checkNotNull(notification(77)).extras.getCharSequence(Notification.EXTRA_TEXT).toString()
            check(text.contains(if(fail)"Не удалось скачать APK" else "Разрешите установку")){"Missing notification result"}
        }
    }
    transfer(null)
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
    transfer(target)
    check(Updates.message.contains("Не удалось скачать APK"))
    check(Updates.run(app,true,target))
    check(requests.get()>before && cache.readBytes().contentEquals(fixture))
}
