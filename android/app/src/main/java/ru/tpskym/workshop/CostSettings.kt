package ru.tpskym.workshop

import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.core.content.IntentCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.text.DateFormat
import java.util.Date

internal class CostRequest(val uri:Uri?=null,val text:String?=null)

internal fun sharedCosts(intent:Intent):CostRequest=runCatching {
    val stream=IntentCompat.getParcelableExtra(intent,Intent.EXTRA_STREAM,Uri::class.java)
    val clip=intent.clipData
    require(clip==null || clip.itemCount==1)
    val uri=if(intent.action==Intent.ACTION_VIEW)intent.data else stream ?: clip?.getItemAt(0)?.uri
    if(uri!=null)CostRequest(uri=uri)
    else CostRequest(text=intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString())
}.getOrElse{CostRequest()}

private const val costLimit=900000
internal fun readCostText(input:InputStream):String {
    val data=ByteArrayOutputStream()
    val buffer=ByteArray(8192)
    while(true){
        val n=input.read(buffer)
        if(n<0)break
        require(n>0 && data.size()+n<=costLimit)
        data.write(buffer,0,n)
    }
    return data.toByteArray().decodeToString(throwOnInvalidSequence=true)
}

@Composable
internal fun CostImport(app:Workshop,request:CostRequest){
    var error by remember { mutableStateOf("") }
    var candidate by remember { mutableStateOf<Pair<String,Int>?>(null) }
    var combined by remember{mutableStateOf<org.json.JSONObject?>(null)}
    var firebase by remember { mutableStateOf<Pair<String,String>?>(null) }
    var saving by remember { mutableStateOf(false) }
    fun close(){if(app.costRequest===request && !saving)app.costRequest=null}
    LaunchedEffect(request){
        val text=withContext(Dispatchers.IO){
            runCatching {
                request.uri?.let{uri->
                    require(uri.scheme==ContentResolver.SCHEME_CONTENT)
                    app.contentResolver.openInputStream(uri)?.use(::readCostText)
                } ?: request.text
            }.getOrNull()
        }
        if(text.isNullOrBlank()||text.length>costLimit){
            error="Не удалось прочитать данные. Выберите один JSON с себестоимостью или настройками Firebase."
            return@LaunchedEffect
        }
        val obj=runCatching{org.json.JSONObject(text)}.getOrNull()
        if(obj?.optString("type")=="workshop-setup-v1"){
            combined=obj
            return@LaunchedEffect
        }
        if(obj?.optString("type")=="workshop-reply-v1"){
            error="Откройте этот ответ на Mac через «Принять ответ телефона»."
            return@LaunchedEffect
        }
        if(app.keys.wb.isEmpty()&&app.keys.client.isEmpty()){
            error="Сначала подключите WB или Ozon в настройках, затем повторите импорт."
            return@LaunchedEffect
        }
        if(obj?.has("project_info")==true || obj?.has("private_key")==true || obj?.optString("type")=="workshop-phone-v1"){
            when {
                obj.has("private_key")->error="Это закрытый ключ сервера. Не передавайте его на телефон."
                obj.optString("type")=="workshop-phone-v1"->error="Этот файл предназначен для сервера на Mac. Для телефона нужен google-services.json."
                MacLink.config!=null->error="Телефон уже подключён. В настройках «Сервер на Mac» можно поделиться файлом телефона."
                else->runCatching{MacLink.projectName(app,text)}.onSuccess{firebase=text to it}
                    .onFailure{error="Проверьте google-services.json для Android-версии «Мастерской»."}
            }
            return@LaunchedEffect
        }
        // Preview the exact same bytes that will be committed after confirmation.
        app.reports().costList(text){count,_->
            if(count>0)candidate=text to count
            else error=if(count<0)"Не удалось проверить список. Повторите попытку."
                else "Нужен файл из «Себестоимость → Скачать себестоимость для Android». Данные не изменены."
        }
    }
    combined?.let{PhoneSetupDialog(app,request,it);return}
    firebase?.let{(raw,project)->
        var connected by remember { mutableStateOf(false) }
        AlertDialog(onDismissRequest=::close,
            title={Text(if(connected)"Телефон подключён к Firebase" else "Подключить Firebase?")},
            text={Text(when{
                saving->"Получаем адрес телефона через Google Play…"
                connected->"Осталось добавить телефон на Mac. Отправьте workshop-phone.json только себе. Файл содержит секрет связи. После импорта удалите сообщение и копии файла."
                else->"Проект $project. Подключайте только настройки от своего сервера. После подключения отправьте файл телефона на Mac."
            })},
            dismissButton={if(!saving)TextButton(onClick=::close){Text(if(connected)"Позже" else "Отмена")}},
            confirmButton={if(!saving)TextButton(onClick={
                if(app.costRequest!==request || saving)return@TextButton
                if(connected){
                    runCatching{PairingFiles.share(app,false)}.onSuccess{close()}.onFailure{
                        Toast.makeText(app,"Не удалось открыть меню отправки",Toast.LENGTH_LONG).show()
                    }
                }else{
                    saving=true
                    runCatching{MacLink.connect(app,raw){message->
                        saving=false
                        if(MacLink.config!=null)connected=true else{error=message;firebase=null}
                    }}.onFailure{saving=false;error="Не удалось подключить Firebase. Проверьте проект и Google Play.";firebase=null}
                }
            }){Text(if(connected)"Поделиться файлом телефона" else "Подключить")}})
        return
    }
    AlertDialog(onDismissRequest=::close,
        title={Text(when{error.isNotBlank()->"Импорт не выполнен";candidate==null->"Проверяем файл";else->"Импорт себестоимости"})},
        text={
            when{
                error.isNotBlank()->Text(error)
                saving->Text("Сохраняем список…")
                candidate==null->Text("Проверяем данные…")
                else->Text("Артикулов в списке · "+candidate?.second+". Заменить себестоимость для подключённых кабинетов и пересчитать итоги за вчера и за оба месяца с учётом налога 4%?")
            }
        },
        dismissButton={if(error.isBlank()&&!saving)TextButton(onClick=::close){Text("Отмена")}},
        confirmButton={
            if(error.isNotBlank())TextButton(onClick=::close){Text("Закрыть")}
            else candidate?.let{(text,_)->
                TextButton(enabled=!saving,onClick={
                    if(saving||app.costRequest!==request)return@TextButton
                    saving=true
                    app.reports().costList(text,true){count,_->
                        saving=false
                        if(count>0){
                            app.costRevision++
                            close()
                            Toast.makeText(app,"Себестоимость загружена · "+count+" арт.",Toast.LENGTH_LONG).show()
                        }else error="Не удалось сохранить список. Проверьте свободное место."
                    }
                }){Text("Загрузить")}
            }
        })
}

@Composable
internal fun CostSettings(app:Workshop) {
    key(app.keys.space){
        var info by remember { mutableStateOf("Проверяем список…") }
        val pick=rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()){uri->
            if(uri!=null)app.costRequest=CostRequest(uri=uri)
        }
        LaunchedEffect(app.costRevision){
            app.reports().costList{count,stamp->
                info=when{
                    count<0->"Не удалось прочитать список"
                    count==0->"Список ещё не загружен"
                    else->"Артикулов · "+count+"   ·   "+DateFormat.getDateTimeInstance(DateFormat.SHORT,DateFormat.SHORT).format(Date(stamp))
                }
            }
        }
        Card(shape=MaterialTheme.shapes.medium){
            Column(Modifier.fillMaxWidth().padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
                Text("Себестоимость",style=MaterialTheme.typography.titleLarge)
                Text("На компьютере скачайте себестоимость для Android. Отправьте JSON себе и в мессенджере выберите «Поделиться» → «Мастерская».")
                Text(info,style=MaterialTheme.typography.titleSmall)
                Button(onClick={
                    pick.launch(arrayOf("application/json","application/octet-stream","text/json","text/plain"))
                },modifier=Modifier.fillMaxWidth().heightIn(min=50.dp)){Text("Выбрать файл")}

            }
        }
    }
}
