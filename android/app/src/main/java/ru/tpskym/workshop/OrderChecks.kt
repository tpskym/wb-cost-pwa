package ru.tpskym.workshop

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun MainActivity.OrderControls(workshop:Workshop){
    Card(Modifier.fillMaxWidth(),shape=MaterialTheme.shapes.medium){
        Column(Modifier.padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
            Text("Уведомления",style=MaterialTheme.typography.titleMedium)
            for((id,title) in listOf(OrderNotice.channel to "Новые заказы",OrderNotice.purchases to "Новые выкупы")){
                FilledTonalButton(onClick={
                    startActivity(Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE,packageName)
                        .putExtra(Settings.EXTRA_CHANNEL_ID,id))
                },modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(title)}
            }
        }
    }
    MacSettings(workshop)
}
