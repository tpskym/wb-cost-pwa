package ru.tpskym.workshop

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

internal object OrderChecks {
    private val format=DateTimeFormatter.ofPattern("dd.MM HH:mm")
    private fun prefs(c:Context)=c.getSharedPreferences("order-checks",Context.MODE_PRIVATE)
    fun record(c:Context,space:String,result:String){
        prefs(c).edit().putString(space,format.format(ZonedDateTime.now())+" · "+result).apply()
    }
    fun status(c:Context,space:String)=prefs(c).getString(space,null)
}

@Composable
internal fun MainActivity.OrderControls(workshop:Workshop,revision:Int){
    val space=workshop.keys.space
    var last by remember(space){mutableStateOf(OrderChecks.status(this,space))}
    var started by remember(space){mutableStateOf(OrderWake.description(workshop))}
    var probe by remember(space){mutableStateOf(OrderProbe.status(workshop))}
    LaunchedEffect(space,revision){
        while(true){
            last=OrderChecks.status(this@OrderControls,space)
            started=OrderWake.description(workshop)
            probe=OrderProbe.status(workshop)
            kotlinx.coroutines.delay(2500L)
        }
    }
    val allowed=remember(revision){OrderNotice.enabled(this)}
    val restricted=remember(revision){getSystemService(ActivityManager::class.java).isBackgroundRestricted}
    val exempt=remember(revision){getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)}
    val vivo=android.os.Build.MANUFACTURER.equals("vivo",true)||android.os.Build.BRAND.equals("iQOO",true)
    Card(Modifier.fillMaxWidth(),shape=androidx.compose.foundation.shape.RoundedCornerShape(24.dp)){
        Column(Modifier.padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            Text("Новые заказы WB и Ozon",style=MaterialTheme.typography.titleMedium)
            Text("Проверка примерно раз в 15 минут. Android может отложить её во время сна.",style=MaterialTheme.typography.bodyMedium)
            if(!allowed)Text("Уведомления о заказах выключены",color=MaterialTheme.colorScheme.error)
            started?.let{Text(it,style=MaterialTheme.typography.bodyMedium)}
            Text(last?.let{"Проверка в фоне · $it"}?:"Фоновых проверок пока нет",style=MaterialTheme.typography.bodyMedium)
            if(restricted)Text("Android ограничивает работу в фоне",color=MaterialTheme.colorScheme.error)
            if(vivo||restricted||!exempt)Text(if(vivo)
                "На vivo разрешите автозапуск и работу в фоне для «Мастерской» в управлении энергопотреблением."
                else "Если уведомления задерживаются, проверьте, разрешена ли работа в фоне в разделе «Батарея».",
                style=MaterialTheme.typography.bodyMedium)
            if(allowed)Button(onClick={workshop.reports().testNotice()},modifier=Modifier.fillMaxWidth()){
                Text("Тестовое уведомление")
            }
            if(allowed){
                OutlinedButton(onClick={
                    OrderProbe.schedule(workshop)
                    probe=OrderProbe.status(workshop)
                },modifier=Modifier.fillMaxWidth()){Text("Проверить фон через $probeDelayMinutes минут")}
                probe?.let{Text(it,style=MaterialTheme.typography.bodyMedium)}
            }
            OutlinedButton(onClick={
                val settings=if(getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled())
                    Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID,OrderNotice.channel)
                else Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                startActivity(settings.putExtra(Settings.EXTRA_APP_PACKAGE,packageName))
            },modifier=Modifier.fillMaxWidth()){Text("Настроить уведомления о заказах")}
            TextButton(onClick={
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:$packageName")))
            },modifier=Modifier.fillMaxWidth()){Text("Фоновая работа и батарея")}
        }
    }
}
