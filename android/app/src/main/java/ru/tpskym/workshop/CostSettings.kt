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
    val uri=stream ?: clip?.getItemAt(0)?.uri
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
    var saving by remember { mutableStateOf(false) }
    fun close(){if(app.costRequest===request && !saving)app.costRequest=null}
    LaunchedEffect(request){
        if(app.keys.wb.isEmpty()&&app.keys.client.isEmpty()){
            error="Сначала подключите WB или Ozon в настройках, затем повторите импорт."
            return@LaunchedEffect
        }
        val text=withContext(Dispatchers.IO){
            runCatching {
                request.uri?.let{uri->
                    require(uri.scheme==ContentResolver.SCHEME_CONTENT)
                    app.contentResolver.openInputStream(uri)?.use(::readCostText)
                } ?: request.text
            }.getOrNull()
        }
        if(text.isNullOrBlank()||text.length>costLimit){
            error="Не удалось прочитать данные. Выберите один файл себестоимости для Android до 900 КБ."
            return@LaunchedEffect
        }
        // Preview the exact same bytes that will be committed after confirmation.
        app.reports().costList(text){count,_->
            if(count>0)candidate=text to count
            else error=if(count<0)"Не удалось проверить список. Повторите попытку."
                else "Нужен файл из «Себестоимость → Скачать себестоимость для Android». Данные не изменены."
        }
    }
    AlertDialog(onDismissRequest=::close,
        title={Text(if(error.isBlank())"Импорт себестоимости" else "Импорт не выполнен")},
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
