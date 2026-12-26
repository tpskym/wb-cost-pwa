package ru.tpskym.workshop

import android.util.Base64
import android.widget.Toast
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import kotlinx.coroutines.*
import org.json.JSONObject
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

internal class PhoneSetup private constructor(val keys:Keys,val firebase:String,val project:String,
    private val secret:SecretKeySpec,private val salt:String,val created:Long){
    fun valid()=System.currentTimeMillis()-created in -300000L..86400000L
    fun reply(phone:JSONObject):String{
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,secret)
        val type="workshop-reply-v1"
        cipher.updateAAD(type.toByteArray())
        val box=cipher.doFinal(MacLink.export(phone).toByteArray())
        return JSONObject().put("type",type).put("salt",salt)
            .put("iv",Base64.encodeToString(cipher.iv,Base64.NO_WRAP))
            .put("box",Base64.encodeToString(box,Base64.NO_WRAP)).toString()
    }
    companion object{
        fun open(app:Workshop,file:JSONObject,code:String):PhoneSetup{
            require(file.getString("type")=="workshop-setup-v1" && code.matches(Regex("[0-9]{20}")))
            fun bytes(k:String)=Base64.decode(file.getString(k),Base64.NO_WRAP)
            val salt=bytes("salt")
            val iv=bytes("iv")
            val box=bytes("box")
            require(salt.size==16 && iv.size==12 && box.size in 17..60016)
            val spec=PBEKeySpec(code.toCharArray(),salt,600000,256)
            val secret=try{SecretKeySpec(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded,"AES")}
                finally{spec.clearPassword()}
            val cipher=Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE,secret,GCMParameterSpec(128,iv))
            cipher.updateAAD("workshop-setup-v1".toByteArray())
            val obj=JSONObject(cipher.doFinal(box).decodeToString(throwOnInvalidSequence=true))
            val firebase=obj.getJSONObject("firebase").toString()
            val keys=Keys.parse(obj.getJSONObject("credentials").toString(),Keys())
            require(keys.wb.isNotEmpty()||keys.client.isNotEmpty())
            return PhoneSetup(keys,firebase,MacLink.projectName(app,firebase),secret,file.getString("salt"),obj.getLong("created"))
        }
    }
}

@Composable
internal fun PhoneSetupDialog(app:Workshop,request:CostRequest,file:JSONObject){
    var code by remember{mutableStateOf("")}
    var candidate by remember{mutableStateOf<PhoneSetup?>(null)}
    var error by remember{mutableStateOf("")}
    var busy by remember{mutableStateOf(false)}
    var connected by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    fun close(){if(!busy && app.costRequest===request)app.costRequest=null}
    fun confirm(){
        if(busy||app.costRequest!==request)return
        val setup=candidate
        error=""
        if(connected){
            runCatching{PairingFiles.share(app,false)}.onSuccess{close()}.onFailure{
                Toast.makeText(app,"Откройте «Сервер на Mac» и повторите отправку.",Toast.LENGTH_LONG).show()
            }
        }else if(setup==null){
            val password=code
            busy=true
            scope.launch{
                val result=withContext(Dispatchers.Default){runCatching{PhoneSetup.open(app,file,password)}.getOrNull()}
                code="";busy=false
                when{
                    result==null->error="Неверный код или повреждённый файл."
                    !result.valid()->error="Срок подключения истёк. Создайте новый файл на Mac и проверьте время телефона."
                    MacLink.config!=null->error="Этот телефон уже подключён. Для нового подключения сначала отключите сервер в настройках."
                    else->candidate=result
                }
            }
        }else{
            if(!setup.valid()){error="Срок подключения истёк. Создайте новый файл.";return}
            busy=true
            runCatching{MacLink.connect(app,setup.firebase,setup,request){note->
                busy=false
                if(MacLink.config!=null && app.keys==setup.keys)connected=true else error=note
            }}.onFailure{busy=false;error="Не удалось подключить Firebase. Проверьте проект и Google Play."}
        }
    }
    AlertDialog(properties=DialogProperties(securePolicy=SecureFlagPolicy.SecureOn),
        onDismissRequest=::close,
        title={Text(if(connected)"Отправьте ответ на Mac" else "Подключить телефон")},
        text={Column(verticalArrangement=Arrangement.spacedBy(12.dp)){
            val setup=candidate
            when{
                busy->Text(if(setup==null)"Проверяем файл…" else "Получаем адрес телефона…")
                connected->Text("Доступы сохранены. Отправьте зашифрованный ответ себе, сохраните его на Mac и выберите «Принять ответ телефона». Понадобится тот же код.")
                setup==null->{
                    Text("Введите 20 цифр из окна «Мастерской» на Mac.")
                    OutlinedTextField(code,{code=it.filter{c->c in '0'..'9'}.take(20)},singleLine=true,
                        label={Text("Код · "+code.length+" из 20")},visualTransformation=PasswordVisualTransformation(),
                        keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.NumberPassword),modifier=Modifier.fillMaxWidth())
                }
                else->{
                    Text("Firebase · "+setup.project)
                    Text(listOfNotNull("WB".takeIf{setup.keys.wb.isNotBlank()},"Ozon Seller".takeIf{setup.keys.client.isNotBlank()},
                        "Ozon Performance".takeIf{setup.keys.adsId.isNotBlank()}).joinToString(" · "))
                    Text(if(app.keys.ready)"Заменить текущие доступы этим набором и подключить уведомления?" else "Сохранить доступы и подключить уведомления?")
                }
            }
            if(error.isNotBlank())Text(error,color=MaterialTheme.colorScheme.error)
        }},
        confirmButton={if(!busy)Button(enabled=candidate!=null||code.length==20,onClick=::confirm){
            Text(if(connected)"Поделиться ответом" else if(candidate==null)"Проверить" else "Подключить")
        }},
        dismissButton={if(!busy)TextButton(onClick=::close){Text(if(connected)"Позже" else "Отмена")}})
}
