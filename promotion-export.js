import {dateRange} from './ozon-analytics.js?v=0.2.392';
import {adRatio,periodRatio,promotionSummaryDays} from './ozon-promotion.js?v=0.2.542';

const text=(label,width=26)=>({label,type:'text',width});
const date={label:'Дата',type:'date',width:15};
const integer=(label,width=18)=>({label,type:'integer',width});
const campaignColumns=[text('ID кампании',19),text('Кампания',42),text('В архиве',15)];
const status=text('Статус дня',24);

export function promotionSheets({from,to,today,groups,byId,names,archived,selection,metrics,aggregate}){
 const days=dateRange(from,to);
 const columns=metrics.map(([label,,unit])=>({
  label:unit?label+', '+unit:label,type:unit==='%'?'percent':unit==='₽'?'number':'integer',
  width:Math.max(14,label.length+6)
 }));

 const entries=[];
 for(const {entry,rows} of groups){
  const product=byId.get(entry.id);
  for(const row of rows){
   if(row.day<from||row.day>to||!selection.has(row.campaignId))continue;
   entries.push({row,product});
  }
 }
 if(!entries.length)throw Error('За этот период нет сохранённых данных. Загрузите статистику Ozon.');
 entries.sort((a,b)=>a.row.day.localeCompare(b.row.day)||a.row.campaignId.localeCompare(b.row.campaignId));
 const summary=promotionSummaryDays(entries.map(e=>e.row));
 const campaigns=new Map();
 const data=day=>day===today?'День ещё идёт':'Есть данные';
 const info=id=>[id,names.get(id)?.trim()||'Без названия',archived.has(id)?'Да':'Нет'];
 const fraction=(n,unit)=>n==null?null:unit==='%'?n/100:n;
 const ratios=new Set(['attributedSales','sales','totalSales']);
 const values=(m,parts)=>metrics.map(([,measure,unit,kind])=>{
  if(!m)return null;
  if(ratios.has(kind))return fraction(adRatio(m,kind),unit);
  return fraction(parts&&kind==='average'?aggregate(Array.from(parts.values(),measure),kind):measure(m),unit);
 });
 const totals=list=>metrics.map(([,measure,unit,kind])=>
  fraction(ratios.has(kind)?periodRatio(list,kind):aggregate(list.map(measure),kind),unit));
 const daily={name:'Дни',columns:[date,status,integer('Кампаний с данными',25),...columns],rows:[]};
 const breakdown={name:'Кампании по дням',columns:[date,...campaignColumns,status,...columns],rows:[]};
 for(const day of days){
  const group=summary.get(day);
  daily.rows.push([day,group?data(day):'Нет данных',group?.campaigns.size??null,...values(group?.totals,group?.campaigns)]);
  for(const [id,m] of group?.campaigns??[]){
   if(!campaigns.has(id))campaigns.set(id,[]);
   campaigns.get(id).push(m);
   breakdown.rows.push([day,...info(id),data(day),...values(m)]);
  }
 }
 const campaign={name:'Кампании',columns:[...campaignColumns,integer('Дней с данными',21),...columns],
  rows:[...campaigns].map(([id,list])=>[...info(id),list.length,...totals(list)])};
 const products={name:'Товары по дням',columns:[date,...campaignColumns,text('Артикул',32),text('SKU Ozon',26),text('Товар',50),text('Группа',25),status,...columns],
  rows:entries.map(({row,product:p})=>{
   const m=promotionSummaryDays([row]).get(row.day).totals;
   return [row.day,...info(row.campaignId),p?.sku??'',(row.skus??[]).join(', '),[p?.name,p?.variantNote].filter(Boolean).join(' · '),p?.productGroup??'',data(row.day),...values(m)];
  })};
 const guide={name:'Об отчёте',columns:[text('Параметр',28),text('Значение',105)],rows:[
  ['Отчёт','Ozon Performance · оплата за клик · сохранённая статистика'],
  ['Период (Москва)',from+' — '+to],
  ['Дней с данными',summary.size+' из '+days.length],
  ['Охват','Все листы учитывают фильтр кампаний и показ архивных. Кампании без статистики не включены.'],
  ['Полнота','Отсутствующие дни отмечены на листе «Дни». Наличие строк не гарантирует полноту дня.'],
  ['Пропуски','Пустое значение означает, что показатель неизвестен или не определён. Ноль передан числом.'],
  ['Уровни отчёта','Листы описывают один набор данных. Не складывайте показатели разных листов.'],
  ['Товары по дням','Одна строка на дату, кампанию и товар. Несколько SKU в ячейке учтены вместе.'],
  ['Идентификаторы','Артикул и название из локального каталога. SKU из исходной статистики, если он сохранён.'],
  ['ДРР','Расход с НДС / продажи с вариантами. ДРР за период рассчитывается по суммам.'],
  ['Средние','CTR и средние цены усреднены как в интерфейсе. В «Днях» по кампаниям, в «Кампаниях» по дням.'],
  ['Расход с НДС','Расход из рекламной статистики может включать бонусы. Денежные списания сверяйте по начислениям.']
 ]};
 return [daily,campaign,breakdown,products,guide];
}

export function renderPromotionExport(tabs,context){
 const doc=tabs.ownerDocument;
 let bar=tabs.closest('.promotion-view-actions');
 if(!bar){
  bar=doc.createElement('div');
  bar.className='promotion-view-actions';
  tabs.before(bar);
  bar.append(tabs);
 }
 let button=bar.querySelector('[data-promotion-excel]');
 if(!button){
  button=doc.createElement('button');
  button.type='button';
  button.dataset.promotionExcel='';
  button.textContent='Скачать Excel';
  bar.append(button);
 }
 const {from,to,groups,selection,busy}=context;
 const hasRows=groups.some(group=>group.rows.some(row=>row.day>=from&&row.day<=to&&selection.has(row.campaignId)));
 button.disabled=busy||!hasRows;
 button.title=hasRows?'Сохранённые данные за выбранные даты с учётом фильтра кампаний':'Нет данных по выбранным датам и кампаниям';
 button.onclick=async function download(){
  if(button.disabled)return;
  button.disabled=true;
  button.textContent='Готовим Excel…';
  try{
   const sheets=promotionSheets(context);
   const {excelWorkbook}=await import('./excel-export.js?v=0.2.600');
   const blob=await excelWorkbook(sheets);
   if(!button.isConnected||button.onclick!==download)return;
   const link=doc.createElement('a');
   link.download='Ozon_Performance_'+from+'_'+to+'.xlsx';
   link.href=URL.createObjectURL(blob);
   bar.append(link);link.click();link.remove();
   setTimeout(()=>URL.revokeObjectURL(link.href),60000);
  }catch(error){
   if(button.onclick===download)context.message(error.message||'Не удалось сформировать Excel.');
  }finally{
   if(button.onclick===download)button.disabled=false;
   button.textContent='Скачать Excel';
  }
 };
}
