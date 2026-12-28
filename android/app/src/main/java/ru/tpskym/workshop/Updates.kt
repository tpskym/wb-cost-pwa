package ru.tpskym.workshop

import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.*
import android.util.Xml
import org.xmlpull.v1.XmlPullParser
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.work.*
import org.json.JSONArray
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

internal object Updates {
    private const val channel="versions"
    private val worker=Executors.newSingleThreadExecutor()
    val busy=AtomicBoolean(false)
    var available by mutableStateOf<Release?>(null)
    var message by mutableStateOf("")
    private val main=Handler(Looper.getMainLooper())
    private fun status(text:String){main.post{message=text}}
    var active by mutableStateOf(false)
        private set
    var progress by mutableStateOf<UpdateProgress?>(null)
        private set
    private fun prefs(c:Context)=c.getSharedPreferences("updates",Context.MODE_PRIVATE)
    fun checkOnLaunch(app:Workshop) { check(app) }
    // Reserve the entire operation before enqueueing, including WorkManager runs.
    @Synchronized private fun acquire():Boolean {
        if(!busy.compareAndSet(false,true))return false
        active=true
        return true
    }
    @Synchronized private fun release(){
        progress=null
        active=false
        busy.set(false)
    }
    fun check(app:Workshop,manual:Boolean=false):Boolean {
        if(!acquire())return false
        val requested=if(manual)available else null
        try{worker.execute{execute(app,manual,requested)}}
        catch(e:Exception){release();status("Не удалось начать проверку");return false}
        return true
    }
    private fun connect(url:String):HttpURLConnection {
        val c=URL(url).openConnection() as HttpURLConnection
        c.instanceFollowRedirects=false
        c.connectTimeout=10000;c.readTimeout=30000
        c.setRequestProperty("User-Agent","Workshop-Android/"+BuildConfig.VERSION_NAME)
        return c
    }
    private fun requireOk(c:HttpURLConnection){
        val code=c.responseCode
        if(code!=200)throw HttpFailure(code)
    }
    private fun latest():Release? {
        return try{apiRelease()}catch(first:Exception){
            status("Проверяем резервную ленту GitHub…")
            try{feedRelease()}catch(_:Exception){throw first}
        }
    }
    private fun feedRelease():Release? {
        val c=connect("$releasePage.atom").apply{readTimeout=10000}
        try{
            requireOk(c)
            return c.inputStream.use{stream->
                val xml=Xml.newPullParser()
                xml.setInput(stream,"UTF-8")
                var best:Release?=null
                var link=""
                var title=""
                var notes=""
                var found=false
                while(xml.next()!=XmlPullParser.END_DOCUMENT){
                    if(xml.eventType==XmlPullParser.START_TAG)when(xml.name){
                        "entry"->{link="";title="";notes=""}
                        "link"->if(xml.getAttributeValue(null,"rel")=="alternate")link=xml.getAttributeValue(null,"href").orEmpty()
                        "title"->title=xml.nextText()
                        "content"->notes=xml.nextText()
                    }
                    if(xml.eventType==XmlPullParser.END_TAG && xml.name=="entry"){
                        val release=UpdatePolicy.feedEntry(link,title,notes,0)?:continue
                        found=true
                        if(release.code>(best?.code?:BuildConfig.VERSION_CODE.toLong()))best=release
                    }
                }
                check(found)
                best
            }
        }finally{c.disconnect()}
    }
    private fun apiRelease():Release? {
        var best:Release?=null
        for(page in 1..100){
            val c=connect("https://api.github.com/repos/$repo/releases?per_page=100&page=$page").apply{readTimeout=10000}
            val list=try{
                requireOk(c)
                JSONArray(c.inputStream.bufferedReader().use{it.readText()})
            }finally{c.disconnect()}
            for(i in 0 until list.length()){
                val row=list.getJSONObject(i)
                if(row.optBoolean("draft")||row.optBoolean("prerelease"))continue
                val tag=row.optString("tag_name")
                val code=Versions.code(tag)?:continue
                if(code<=BuildConfig.VERSION_CODE || code<=(best?.code?:0L))continue
                val assets=row.optJSONArray("assets")?:continue
                for(j in 0 until assets.length()){
                    val a=assets.getJSONObject(j)
                    val sha=a.optString("digest").removePrefix("sha256:")
                    val candidate=UpdatePolicy.release(tag,sha,BuildConfig.VERSION_CODE.toLong())?:continue
                    if(a.optString("name")==candidate.filename && a.optString("browser_download_url")==candidate.url && a.optString("state")=="uploaded")
                        best=candidate
                }
            }
            if(list.length()<100)break
        }
        return best
    }
    private fun download(context:Context,release:Release,file:File){
        fun update(bytes:Long,total:Long){
            val current=UpdateProgress(release.version,bytes,total)
            progress=current
            runCatching{current.show(context)}
        }
        update(0,-1)
        var url=URL(release.url)
        repeat(5) {
            require(url.protocol=="https" && url.host in setOf("github.com","release-assets.githubusercontent.com","objects.githubusercontent.com","github-releases.githubusercontent.com"))
            val c=connect(url.toString())
            try{
                if(c.responseCode in 300..399){url=URL(url,c.getHeaderField("Location"));return@repeat}
                requireOk(c)
                val total=c.contentLengthLong
                var last=0L
                c.inputStream.use{input->file.outputStream().use{out->
                    val block=ByteArray(65536)
                    var size=0L
                    while(true){
                        val n=input.read(block)
                        if(n<0)break
                        size+=n
                        require(size<=150L*1024*1024)
                        out.write(block,0,n)
                        val tick=android.os.SystemClock.elapsedRealtime()
                        if(last==0L || tick-last>=500 || size==total){
                            update(size,total)
                            last=tick
                        }
                    }
                    require(size>0 && (c.contentLengthLong<=0 || size==c.contentLengthLong))
                }}
                return
            }finally{c.disconnect()}
        }
        error("redirect")
    }
    private fun verify(c:Context,f:File,r:Release) {
        val pm=c.packageManager
        val current=pm.getPackageInfo(c.packageName,PackageManager.GET_SIGNING_CERTIFICATES)
        val candidate=requireNotNull(pm.getPackageArchiveInfo(f.absolutePath,PackageManager.GET_SIGNING_CERTIFICATES))
        require(candidate.packageName==c.packageName && candidate.longVersionCode==r.code &&
            candidate.versionName==r.version && candidate.longVersionCode>current.longVersionCode)
        val signers=requireNotNull(current.signingInfo).apkContentsSigners.toSet()
        require(signers.isNotEmpty() && signers==requireNotNull(candidate.signingInfo).apkContentsSigners.toSet())
        run{
            val hash=MessageDigest.getInstance("SHA-256")
            f.inputStream().use{input->
                val block=ByteArray(65536)
                while(true){val n=input.read(block);if(n<0)break;hash.update(block,0,n)}
            }
            require(hash.digest().joinToString(""){"%02x".format(it)}==r.sha)
        }
    }
    @Volatile private var confirmation:Pair<Int,Intent>?=null
    private fun install(c:Context,f:File,version:String,manual:Boolean) {
        val store=prefs(c)
        val active=store.getInt("session",-1)
        if(active>=0 && c.packageManager.packageInstaller.getSessionInfo(active)!=null){
            val action=confirmation?.takeIf{it.first==active}?.second
            val same=store.getString("installVersion",null)==version
            if(same && action!=null && manual){
                main.post { MainActivity.visible?.let { requestConfirmation(it,action) } }
                return
            }
            // If Android killed us while awaiting consent, recover only on an explicit retry.
            if(!store.getBoolean("waiting",false) || (same && (!manual || action!=null))){
                status("Установка уже начата. Подтвердите её в Android.")
                return
            }
            check(store.edit().remove("session").remove("installVersion").remove("waiting").commit())
            c.packageManager.packageInstaller.abandonSession(active)
            c.getSystemService(NotificationManager::class.java).cancel(77)
        }
        confirmation=null
        val pi=c.packageManager.packageInstaller
        val params=PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(c.packageName)
        if(Build.VERSION.SDK_INT>=31)params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        val id=pi.createSession(params)
        try{
            pi.openSession(id).use{session->
                session.openWrite("base.apk",0,f.length()).use{out->
                    f.inputStream().use{it.copyTo(out)};session.fsync(out)
                }
                val intent=Intent(c,InstallResult::class.java).setAction("workshop.install.$id")
                val flags=PendingIntent.FLAG_UPDATE_CURRENT or if(Build.VERSION.SDK_INT>=31)PendingIntent.FLAG_MUTABLE else 0
                check(store.edit().putInt("session",id).putString("installVersion",version)
                    .putBoolean("waiting",false).commit())
                session.commit(PendingIntent.getBroadcast(c,id,intent,flags).intentSender)
            }
        }catch(e:Exception){pi.abandonSession(id);throw e}
    }
    private fun requestConfirmation(activity:MainActivity,intent:Intent){
        try{activity.startActivity(intent)}
        catch(_:Exception){
            confirmation=null
            status("Не удалось открыть установщик Android. Нажмите «Установить» ещё раз.")
        }
    }
    private fun cachedRelease(c:Context,file:File):Release? {
        if(!file.isFile)return null
        val store=prefs(c)
        val cached=UpdatePolicy.release("android-v"+store.getString("cachedVersion",""),
            store.getString("cachedSha","").orEmpty(),BuildConfig.VERSION_CODE.toLong())?:return null
        return cached.takeIf{runCatching{verify(c,file,it)}.isSuccess}
    }
    fun run(c:Context,manual:Boolean=false,requested:Release?=null):Boolean {
        if(!acquire())return true
        return execute(c,manual,requested)
    }
    private fun execute(c:Context,manual:Boolean,requested:Release?):Boolean {
        return try{perform(c,manual,requested)}
        finally{
            runCatching{c.getSystemService(NotificationManager::class.java).cancel(78)}
            release()
        }
    }
    private fun perform(c:Context,manual:Boolean,requested:Release?):Boolean {
        var downloading=false
        val store=prefs(c)
        val file=File(c.cacheDir,"update.apk")
        val temp=File(c.cacheDir,"update-part.apk")
        var stage="Не удалось проверить обновления"
        try {
            val cached=cachedRelease(c,file)
            if(cached!=null)main.post{if(available==null)available=cached}
            val release=UpdatePolicy.retry(manual,cached,requested){
                status("Проверяем GitHub…")
                latest()
            }
            main.post{available=release}
            if(release==null){
                store.edit().remove("pending").remove("cachedVersion").remove("cachedSha").apply()
                file.delete()
                status("Установлена актуальная версия")
                return true
            }
            val known=store.getString("pending",null)==release.version
            store.edit().putString("pending",release.version).apply()
            status("Доступна версия "+release.version)
            if(!manual && store.getString("declined",null)==release.version){
                status("Установка отменена. Для повтора нажмите «Установить ${release.version}».")
                return true
            }
            if(release!=cached){
                stage="Не удалось скачать APK"
                status("Загружаем версию "+release.version)
                downloading=true
                download(c,release,temp)
                runCatching{progress?.show(c,true)}
                progress=null
                stage="Не удалось проверить APK"
                status("Проверяем файл и подпись…")
                try{verify(c,temp,release)}catch(_:IllegalArgumentException){throw InvalidApk()}
                check(temp.renameTo(file))
                store.edit().putString("cachedVersion",release.version).putString("cachedSha",release.sha).apply()
            }
            stage="Не удалось запустить установку"
            if(c.packageManager.canRequestPackageInstalls()){
                status("Открываем установщик Android…")
                install(c,file,release.version,manual)
            }else{
                val text="Версия "+release.version+" загружена. Разрешите установку из «Мастерской»."
                status(text)
                if(downloading||!known)runCatching{notify(c,text)}
            }
            return true
        } catch(e:Exception){
            val text=UpdatePolicy.failure(stage,e)
            status(text)
            if(downloading)runCatching{notify(c,text)}
            return false
        } finally {temp.delete()}
    }
    fun notify(c:Context,text:String,intent:Intent=Intent(c,MainActivity::class.java).setAction("workshop.updates")){
        val nm=c.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(channel,"Обновления",NotificationManager.IMPORTANCE_DEFAULT))
        val click=PendingIntent.getActivity(c,77,intent,PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        if(!nm.areNotificationsEnabled())return
        nm.notify(77,Notification.Builder(c,channel).setSmallIcon(R.drawable.workshop).setColor(c.getColor(R.color.workshop_notification)).setContentTitle("Мастерская")
            .setContentText(text).setContentIntent(click).setAutoCancel(true).build())
    }
    fun result(c:Context,status:Int,intent:Intent){
        val store=prefs(c)
        val id=intent.action?.removePrefix("workshop.install.")?.toIntOrNull()?:return
        if(id!=store.getInt("session",-1))return
        val version=store.getString("installVersion",null)?:return
        if(status!=PackageInstaller.STATUS_PENDING_USER_ACTION){
            confirmation=null
            val change=store.edit().remove("session").remove("installVersion").remove("waiting")
            if(status==PackageInstaller.STATUS_FAILURE_ABORTED)change.putString("declined",version)
            change.apply()
            c.getSystemService(NotificationManager::class.java).cancel(77)
        }
        when(status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION->{
                @Suppress("DEPRECATION")
                val confirm=intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)?:return
                confirmation=id to confirm
                store.edit().putBoolean("waiting",true).apply()
                val text="Подтвердите установку обновления"
                status(text)
                val screen=MainActivity.visible
                if(screen!=null) requestConfirmation(screen,confirm)
                else notify(c,text,confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            PackageInstaller.STATUS_SUCCESS->status("Обновление установлено")
            PackageInstaller.STATUS_FAILURE_ABORTED->status("Установка отменена. Нажмите «Установить $version» для повтора.")
            PackageInstaller.STATUS_FAILURE_STORAGE->status("Недостаточно места для установки. Освободите место и повторите.")
            PackageInstaller.STATUS_FAILURE_BLOCKED->status("Android заблокировал установку. Проверьте разрешение для «Мастерской».")
            PackageInstaller.STATUS_FAILURE_CONFLICT->status("Конфликт с установленной версией. Не удаляйте приложение.")
            PackageInstaller.STATUS_FAILURE_INVALID->status("Android отклонил файл APK. Скачайте его с GitHub.")
            else->{
                status("Обновление не установлено. Можно повторить вручную.")
            }
        }
    }
}
class InstallResult:BroadcastReceiver() {
    override fun onReceive(c:Context,i:Intent) {
        Updates.result(c,i.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE),i)
    }
}
class UpdateWorker(c:Context,p:WorkerParameters):Worker(c,p){
    override fun doWork()=if(Updates.run(applicationContext))Result.success() else Result.retry()
}

@Composable internal fun UpdateSettings(activity:MainActivity) {
    val update=Updates.available
    val transfer=Updates.progress
    val busy=Updates.active
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
            Text("Обновление",style=MaterialTheme.typography.titleLarge)
            Text("Установлена версия "+BuildConfig.VERSION_NAME,style=MaterialTheme.typography.bodyMedium)
            if(transfer!=null){
                Text("Загрузка Мастерской "+transfer.version,style=MaterialTheme.typography.titleMedium)
                val percent=transfer.percent
                if(percent==null)LinearProgressIndicator(Modifier.fillMaxWidth())
                else LinearProgressIndicator(progress={percent/100f},modifier=Modifier.fillMaxWidth())
                Text(transfer.details,style=MaterialTheme.typography.bodyMedium)
            }else{
                Text(Updates.message.ifEmpty{"Проверка обновлений выполняется автоматически"})
                if(busy)LinearProgressIndicator(Modifier.fillMaxWidth())
            }
            Button(enabled=!busy,modifier=Modifier.fillMaxWidth(),onClick={
                if(Updates.busy.get())return@Button
                if(update!=null && !activity.packageManager.canRequestPackageInstalls())
                    activity.allowInstall()
                else Updates.check(activity.application as Workshop,true)
            }) {Text(when{
                transfer!=null->"Скачивание…"
                busy->"Подождите…"
                update==null->"Проверить обновления"
                else->"Установить "+update.version
            })}
            TextButton(enabled=!busy,onClick={
                if(Updates.busy.get())return@TextButton
                val page=update?.url?:releasePage
                try { activity.startActivity(Intent(Intent.ACTION_VIEW,Uri.parse(page))) }
                catch(_:ActivityNotFoundException){ Updates.message="Браузер не найден. Откройте GitHub на другом устройстве." }
            }) { Text(if(update==null)"Открыть выпуски на GitHub" else "Скачать APK в браузере") }
            if(Build.VERSION.SDK_INT>=33 && activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                TextButton(onClick={activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS),10)}){Text("Разрешить уведомления")}
        }
    }
}
