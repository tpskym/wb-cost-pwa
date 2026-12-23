package ru.tpskym.workshop

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

internal data class ReportOption(val id:String,val title:String,val detail:String,val icon:Int,val ink:Color,val pastel:Color)

internal val reportOptions=listOf(
    ReportOption("accruals","Начисления WB и Ozon","Выручка, комиссии и выплаты",R.drawable.report_receipt,Color(0xFF79521E),Color(0xFFFFF0D5)),
    ReportOption("profit","Прибыль по дням","Удержания, себестоимость, налог и итог",R.drawable.report_tag,Color(0xFF79521E),Color(0xFFFFF0D5)),
    ReportOption("finance","Финансы виджетов","Загрузка текущего и прошлого месяца",R.drawable.report_finance,Color(0xFF79521E),Color(0xFFFFF0D5)),
    ReportOption("product-orders","Заказы по товарам","Количество и сумма по артикулам",R.drawable.report_box,Color(0xFF246850),Color(0xFFD7F1E5)),
    ReportOption("price-profit","Цены","Цены товаров на обеих площадках",R.drawable.report_tag,Color(0xFF79521E),Color(0xFFFFF0D5)),
    ReportOption("clusters","Кластеры Ozon","Заказы и остатки по кластерам",R.drawable.report_map,Color(0xFF136664),Color(0xFFD5F2F1)),
    ReportOption("funnel","Воронка","От просмотров до заказов",R.drawable.report_funnel,Color(0xFF136664),Color(0xFFD5F2F1)),
    ReportOption("promotion","Поиск и продвижение Ozon","Запросы и рекламные кампании",R.drawable.report_search,Color(0xFF684796),Color(0xFFEEE4FC))
)

@Composable
private fun ReportIcon(item:ReportOption,active:Boolean) {
    val colors=MaterialTheme.colorScheme
    val dark=colors.surface.luminance()<0.5f
    val bg=if(active && !dark)item.ink else if(dark)item.ink.copy(alpha=0.36f) else item.pastel
    val fg=if(active && !dark)Color.White else if(dark)item.pastel else item.ink
    Box(Modifier.size(48.dp).background(bg,CircleShape),contentAlignment=Alignment.Center){
        Icon(painterResource(item.icon),null,tint=fg,modifier=Modifier.size(24.dp))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ReportPicker(current:String,modifier:Modifier=Modifier,onSelect:(String)->Unit) {
    val selected=reportOptions.firstOrNull{it.id==current}?:reportOptions.first()
    var open by rememberSaveable { mutableStateOf(false) }
    val colors=MaterialTheme.colorScheme
    val screen=LocalConfiguration.current
    val compact=screen.screenWidthDp<360 || screen.fontScale>1.15f
    val short=screen.screenHeightDp<660 || screen.fontScale>1.15f
    Row(modifier.clip(MaterialTheme.shapes.medium).background(colors.surface)
        .clickable(role=Role.Button,onClickLabel="Выбрать отчёт"){open=true}
        .padding(horizontal=12.dp,vertical=10.dp),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
        if(!compact)ReportIcon(selected,true)
        Column(Modifier.weight(1f)){
            Text("Аналитика",color=colors.primary,style=MaterialTheme.typography.labelMedium)
            Text(selected.title,style=MaterialTheme.typography.titleSmall,fontWeight=FontWeight.Bold,
                maxLines=3,overflow=TextOverflow.Ellipsis,color=colors.onSurface)
        }
        Icon(Icons.Default.KeyboardArrowDown,null,tint=colors.primary)
    }
    if(!open)return
    val sheet=rememberModalBottomSheetState(skipPartiallyExpanded=true)
    val scope=rememberCoroutineScope()
    var closing by remember { mutableStateOf(false) }
    fun close(){
        if(closing)return
        closing=true
        scope.launch {
            try{sheet.hide()}finally{open=sheet.isVisible;closing=false}
        }
    }
    ModalBottomSheet(onDismissRequest={open=false},sheetState=sheet,containerColor=colors.surface,
        dragHandle={BottomSheetDefaults.DragHandle(modifier=Modifier.padding(top=2.dp))}){
        Row(Modifier.fillMaxWidth().padding(start=24.dp,end=12.dp),verticalAlignment=Alignment.CenterVertically){
            Text("Выберите отчёт",Modifier.weight(1f),style=MaterialTheme.typography.headlineSmall,
                fontWeight=FontWeight.Bold,color=colors.onSurface)
            IconButton(onClick={close()}){Icon(Icons.Default.Close,"Закрыть",tint=colors.onSurface)}
        }
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).selectableGroup()
            .padding(start=20.dp,end=20.dp,top=12.dp,bottom=24.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            for(item in reportOptions){
                val active=item==selected
                val ink=if(active)colors.onSecondaryContainer else colors.onSurface
                Row(Modifier.fillMaxWidth().clip(MaterialTheme.shapes.medium)
                    .background(if(active)colors.secondaryContainer else colors.surfaceContainerHigh.copy(alpha=.6f))
                    .selectable(selected=active,role=Role.RadioButton){
                        if(!closing && !active)onSelect(item.id)
                        close()
                    }.padding(horizontal=if(compact)12.dp else 16.dp,vertical=if(short)10.dp else 16.dp),
                    verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(if(compact)9.dp else 12.dp)){
                    ReportIcon(item,active)
                    Column(Modifier.weight(1f),verticalArrangement=Arrangement.spacedBy(2.dp)){
                        Text(item.title,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold,color=ink)
                        Text(item.detail,style=MaterialTheme.typography.bodySmall,color=ink.copy(alpha=0.78f))
                    }
                    if(active)Icon(Icons.Default.Check,null,Modifier.size(24.dp).background(colors.primary,CircleShape).padding(4.dp),tint=colors.surface)
                }
            }
        }
    }
}
