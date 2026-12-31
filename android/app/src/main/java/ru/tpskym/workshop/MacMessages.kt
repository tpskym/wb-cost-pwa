package ru.tpskym.workshop

import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

internal object MacLink {
    var config by mutableStateOf<JSONObject?>(null)
        private set
    var stale by mutableStateOf(false)
    private fun init(app:Workshop,o:JSONObject){
        val options=FirebaseOptions.Builder().setApplicationId(o.getString("app"))
            .setApiKey(o.getString("api")).setProjectId(o.getString("project"))
            .setGcmSenderId(o.getString("sender")).build()
        val current=FirebaseApp.getApps(app).firstOrNull{it.name==FirebaseApp.DEFAULT_APP_NAME}
        if(current==null)FirebaseApp.initializeApp(app,options)
        else require(current.options.applicationId==options.applicationId)
    }
    fun restore(app:Workshop){
        runCatching{
            val o=app.vault.readPhone()?:return
            if(o.optString("space")!=app.keys.space)return
            init(app,o)
            config=o
            stale=app.getSharedPreferences("mac",0).getBoolean("stale",false)
        }
    }
    fun forget(){
        PairingFiles.clear()
        config=null
        stale=false
    }
    fun disconnect(app:Workshop){
        app.vault.write(app.keys,null)
        forget()
    }
    private fun settings(app:Workshop,raw:String):JSONObject{
        require(raw.toByteArray().size<=128000)
        val obj=JSONObject(raw)
        require(!obj.has("private_key"))
        val project=obj.getJSONObject("project_info")
        val clients=obj.getJSONArray("client")
        val client=(0 until clients.length()).map{clients.getJSONObject(it)}.first{
            it.getJSONObject("client_info").getJSONObject("android_client_info").getString("package_name")==app.packageName
        }
        val values=JSONObject()
            .put("app",client.getJSONObject("client_info").getString("mobilesdk_app_id"))
            .put("sender",project.getString("project_number")).put("project",project.getString("project_id"))
            .put("api",client.getJSONArray("api_key").getJSONObject(0).getString("current_key"))
        require(values.getString("project").matches(Regex("[a-z][a-z0-9-]{4,29}")))
        val sender=values.getString("sender")
        require(sender.matches(Regex("[0-9]{1,20}")) && values.getString("app").startsWith("1:$sender:android:"))
        require(values.getString("api").isNotBlank())
        return values
    }
    fun projectName(app:Workshop,raw:String)=settings(app,raw).getString("project")
    fun connect(app:Workshop,raw:String,setup:PhoneSetup?=null,request:CostRequest?=null,
                qrKeys:Keys?=null,qrActive:()->Boolean={false},done:(String)->Unit){
        require(config==null)
        val original=app.keys
        val keys=setup?.keys?:qrKeys?:original
        val digest=MessageDigest.getInstance("SHA-256").digest((keys.wbId+"\u0000"+keys.client).toByteArray()).joinToString(""){"%02x".format(it)}
        val o=settings(app,raw).put("space",keys.space).put("account",digest)
            .put("key",Base64.encodeToString(ByteArray(32).also{SecureRandom().nextBytes(it)},Base64.NO_WRAP))
        init(app,o)
        FirebaseMessaging.getInstance().token.addOnCompleteListener{task->
            var storing=false
            runCatching{
                require(app.keys==original && task.isSuccessful && config==null)
                o.put("token",task.result)
                if(setup!=null){
                    require(request!=null && app.costRequest===request && setup.valid())
                    o.put("reply",setup.reply(o))
                }
                if(qrKeys!=null)require(qrActive())
                storing=true
                if(setup!=null || qrKeys!=null)app.importKeys(keys,registration=o) else app.vault.write(keys,o)
                config=o
                stale=false
                app.getSharedPreferences("mac",0).edit().clear().apply()
            }.onSuccess{MainActivity.visible?.offerOrderPermission();done("Поделитесь файлом телефона или сохраните его для переноса на Mac.")}
                .onFailure{done(if(storing)"Не удалось сохранить подключение. Проверьте свободное место." else "Не удалось получить адрес телефона. Проверьте Google Play и интернет.")}
        }
    }
    fun response(o:JSONObject):String=o.optString("reply").ifBlank{export(o)}
    fun export(o:JSONObject):String=JSONObject().apply{
        put("type","workshop-phone-v1")
        for(k in listOf("token","project","account","key"))put(k,o.getString(k))
    }.toString()
    fun dispatch(app:Workshop,o:JSONObject,message:RemoteMessage):Boolean {
        if(o.optString("space")!=app.keys.space||o.optString("sender").isBlank()||
            message.from!=o.optString("sender"))return false
        val data=message.data
        if("desktopVersion" in data)return false
        if(AndroidUpdate.field in data){
            val notice=message.notification?:return false
            if(notice.channelId!=AndroidUpdate.channel||notice.tag!=AndroidUpdate.tag)return false
            val version=AndroidUpdate.version(data)?:return false
            return AndroidUpdate.show(app,version)
        }
        return receive(app,o,data["box"]?:return false)
    }

    fun receive(app:Workshop,o:JSONObject,box:String):Boolean{
        if(o.getString("space")!=app.keys.space)return false
        val data=Base64.decode(box,Base64.DEFAULT)
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,SecretKeySpec(Base64.decode(o.getString("key"),Base64.DEFAULT),"AES"),
            GCMParameterSpec(128,data.copyOfRange(0,12)))
        val order=JSONObject(String(cipher.doFinal(data,12,data.size-12)))
        val sent=order.getLong("sent")
        if(System.currentTimeMillis()-sent !in -300000L..3600000L)return false
        order.remove("epoch")
        val source=order.getString("source")
        val channel=if(source.endsWith("-buyout"))OrderNotice.purchases else OrderNotice.channel
        order.remove("summary") // Old senders may still include counters.
        if(source!="test"){
            runCatching { app.queueLiveRefresh(o.getString("space")) }
            if(sent<OrderNotice.epoch(app,channel))return false
        }
        return OrderNotice.show(app,o.getString("space"),order,test=source=="test")
    }
}

class MacMessages:FirebaseMessagingService(){
    override fun onNewToken(token:String){
        val o=MacLink.config?:return
        if(token!=o.optString("token")){
            MacLink.stale=true
            getSharedPreferences("mac",0).edit().putBoolean("stale",true).apply()
        }
    }
    override fun onMessageReceived(message:RemoteMessage){
        val o=MacLink.config?:return
        runCatching{MacLink.dispatch(application as Workshop,o,message)}
    }
}

@Composable
internal fun MacSettings(app:Workshop){
    var sharing by remember{mutableStateOf<Boolean?>(null)}
    var open by remember{mutableStateOf(false)}
    var note by remember{mutableStateOf("")}
    val o=MacLink.config
    val load=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
        if(uri!=null)runCatching{
            val data=app.contentResolver.openInputStream(uri)!!.use{input->
                val bytes=ByteArray(128001)
                var n=0
                while(n<bytes.size){
                    val amount=input.read(bytes,n,bytes.size-n)
                    if(amount<=0)break
                    n+=amount
                }
                bytes.copyOf(n)
            }
            require(data.size<=128000)
            note="Регистрация в Google Play…"
            MacLink.connect(app,String(data)){note=it}
        }.onFailure{note="Проверьте google-services.json для «Мастерской». При смене проекта перезапустите приложение."}
    }
    val save=rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")){uri->
        if(uri!=null&&o!=null)note=runCatching{
            app.contentResolver.openOutputStream(uri,"wt")!!.use{it.write(MacLink.response(o).toByteArray())}
            "Файл сохранён. Удалите копии после импорта на Mac."
        }.getOrElse{"Не удалось записать файл"}
    }
    FilledTonalButton(onClick={open=!open},modifier=Modifier.fillMaxWidth()){
        Text(if(open)"Свернуть настройки Mac" else "Сервер на Mac")
    }
    if(open){
        Text("Заказы и выкупы проверяет Mac. Виджеты обновляются отдельно.",style=MaterialTheme.typography.bodyMedium)
        if(o==null){
            Text("Выберите google-services.json из Firebase для Android. Ключ сервера сюда не загружайте.")
            Button(onClick={load.launch(arrayOf("*/*"))},modifier=Modifier.fillMaxWidth()){Text("Подключить Firebase")}
        }else{
            Text("Проект · "+o.optString("project"))
            if(o.has("reply"))Text("Ответ зашифрован. Для добавления на Mac нужен код из окна подключения.")
            if(MacLink.stale)Text("Адрес изменился. Отключите и подключите заново.",color=MaterialTheme.colorScheme.error)
            else {
                Text("Файл содержит секрет связи. Передайте его только на свой Mac.")
                Button(onClick={sharing=false},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text("Поделиться файлом телефона")}
                OutlinedButton(onClick={save.launch("workshop-phone.json")},modifier=Modifier.fillMaxWidth()){Text("Сохранить файл телефона")}
            }
            FilledTonalButton(onClick={sharing=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){
                Text("Поделиться настройками Firebase")
            }
            sharing?.let{setup->
                AlertDialog(onDismissRequest={sharing=null},
                    title={Text(if(setup)"Для второго телефона" else "Для сервера на Mac")},
                    text={Text(if(setup)"Отправьте google-services.json себе и откройте его на втором телефоне через «Поделиться» → «Мастерская». Ключи кабинетов и секрет телефона не передаются."
                    else "В workshop-phone.json есть секрет связи. Отправьте файл только себе. После добавления на Mac удалите сообщение и копии файла.")},
                    confirmButton={TextButton(onClick={
                        sharing=null
                        runCatching{PairingFiles.share(app,setup)}.onFailure{note="Не удалось открыть меню отправки."}
                    }){Text("Поделиться")}},
                    dismissButton={TextButton(onClick={sharing=null}){Text("Отмена")}})
            }
            TextButton(onClick={note=runCatching{MacLink.disconnect(app);"Приём с Mac отключён"}.getOrDefault("Не удалось отключить сервер")}){Text("Отключить сервер")}
        }
        if(note.isNotEmpty())Text(note)
    }
}
