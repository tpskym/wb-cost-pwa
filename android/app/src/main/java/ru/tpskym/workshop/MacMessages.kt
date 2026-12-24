package ru.tpskym.workshop

import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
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
    private const val file="mac.enc"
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
            val o=JSONObject(app.vault.readData(file)?:return)
            if(o.optString("space")!=app.keys.space)return
            init(app,o)
            config=o
            stale=app.getSharedPreferences("mac",0).getBoolean("stale",false)
        }
    }
    fun disconnect(app:Workshop){
        if(config!=null){
            app.vault.writeData(file,"{}")
            config=null

        }
    }
    fun connect(app:Workshop,raw:String,done:(String)->Unit){
        val obj=JSONObject(raw)
        val project=obj.getJSONObject("project_info")
        val clients=obj.getJSONArray("client")
        val client=(0 until clients.length()).map{clients.getJSONObject(it)}.first{
            it.getJSONObject("client_info").getJSONObject("android_client_info").getString("package_name")==app.packageName
        }
        val keys=app.keys
        val digest=MessageDigest.getInstance("SHA-256").digest((keys.wbId+"\u0000"+keys.client).toByteArray()).joinToString(""){"%02x".format(it)}
        val o=JSONObject().put("space",keys.space).put("account",digest)
            .put("app",client.getJSONObject("client_info").getString("mobilesdk_app_id"))
            .put("sender",project.getString("project_number")).put("project",project.getString("project_id"))
            .put("api",client.getJSONArray("api_key").getJSONObject(0).getString("current_key"))
            .put("key",Base64.encodeToString(ByteArray(32).also{SecureRandom().nextBytes(it)},Base64.NO_WRAP))
        init(app,o)
        FirebaseMessaging.getInstance().token.addOnCompleteListener{task->
            runCatching{
                require(app.keys.space==keys.space && task.isSuccessful && config==null)
                o.put("token",task.result)
                app.vault.writeData(file,o.toString())
                config=o
                stale=false
                app.getSharedPreferences("mac",0).edit().clear().apply()
            }.onSuccess{done("Сохраните файл телефона и перенесите его на Mac.")}
                .onFailure{done("Не удалось получить адрес телефона. Проверьте Google Play и интернет.")}
        }
    }
    fun export(o:JSONObject):String=JSONObject().apply{
        put("type","workshop-phone-v1")
        for(k in listOf("token","project","account","key"))put(k,o.getString(k))
    }.toString()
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
        if(source!="test" && sent<OrderNotice.epoch(app,channel))return false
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
        if(message.from!=o.getString("sender"))return
        runCatching{MacLink.receive(application as Workshop,o,message.data["box"]?:return)}
    }
}

@Composable
internal fun MacSettings(app:Workshop){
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
            app.contentResolver.openOutputStream(uri,"wt")!!.use{it.write(MacLink.export(o).toByteArray())}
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
            if(MacLink.stale)Text("Адрес изменился. Отключите и подключите заново.",color=MaterialTheme.colorScheme.error)
            else {
                Text("Файл содержит секрет связи. Передайте его только на свой Mac.")
                Button(onClick={save.launch("workshop-phone.json")},modifier=Modifier.fillMaxWidth()){Text("Сохранить файл телефона")}
            }
            TextButton(onClick={MacLink.disconnect(app);note="Приём с Mac отключён"}){Text("Отключить сервер")}
        }
        if(note.isNotEmpty())Text(note)
    }
}
