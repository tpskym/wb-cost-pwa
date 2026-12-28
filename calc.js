import {validatePrinters} from './printers.js?v=0.2.592';
import {validateAnalytics} from './ozon-analytics.js?v=0.2.392';
import {validateOzonPromotion} from './ozon-promotion.js?v=0.2.430';
import {filamentTypes} from './filament-stock.js?v=0.2.392';
import {validateExpensesDatabase} from './expenses.js?v=0.2.392';
import {validatePrintQueue} from './print-queue-state.js?v=0.2.392';
export const groups = [
 ['production','Производство','Материалы, оборудование и время'],
 ['packaging','Упаковка','На изделие и на отправляемую партию'],
 ['overhead','Накладные расходы','Постоянные затраты и прочее']
];
export const fields = [
 ['grams','Расход материала с отходами','г','production'],['kgPrice','Цена материала','₽/кг','production'],['minutes','Время одной печати','мин','production'],['yield','Изделий за печать','шт.','production'],['printerPrice','Стоимость 3D-принтера','₽','production'],['printerLife','Ресурс принтера','ч','production'],['watts','Средняя мощность · оценка','Вт','production'],['tariff','Тариф электричества','₽/кВт·ч','production'],['labor','Труд на изделие','₽','production'],['maintenance','Обслуживание на изделие','₽','production'],['defect','Производственный брак','%','production'],['components','Комплектующие','₽/шт.','production'],['design','Разработка модели на изделие','₽','production'],
 ['box','Индивидуальная коробка','₽/шт.','packaging'],['outer','Общая коробка FBO / коробка грузоместа WB','₽','packaging'],['capacity','Изделий в общей коробке','шт.','packaging'],['labelPack','Стоимость партии этикеток','₽','packaging'],['labelCount','Этикеток в купленной партии','шт.','packaging'],['labels','Этикеток на изделие','шт.','packaging'],['outerLabels','Этикеток на общую коробку','шт.','packaging'],['labelPrinter','Стоимость принтера этикеток','₽','packaging'],['labelLife','Ресурс принтера этикеток','этикеток','packaging'],['bubblePrice','Стоимость купленной плёнки','₽','packaging'],['bubbleYield','На сколько изделий хватит плёнки · план','шт.','packaging'],['card','Карточка приветствия','₽/шт.','packaging'],['tape','Скотч, пакет, прочая упаковка','₽/шт.','packaging'],
 ['commission','Комиссия площадки','% цены','sales'],['acquiring','Эквайринг · если отдельно','% цены','sales'],['ads','Реклама','% цены','sales'],['wbDelivery','Готовая доставка из калькулятора WB','₽/продажа','sales'],['deliveryPercent','Доставка WB · доля при исходной цене','% цены','sales'],['logistics','Прямая логистика на отправку','₽','sales'],['reverse','Обратная логистика на невыкуп','₽','sales'],['delivery','Доставка общей коробки до приёмки','₽/коробка','sales'],['acceptance','Приёмка','₽/шт.','sales'],['storage','Хранение','₽/шт.','sales'],['penalties','Штрафы, прочие удержания','₽/шт.','sales'],['buyout','Плановый выкуп','%','sales'],['loss','Потеря стоимости при невыкупе','%','sales'],
 ['rent','Аренда за месяц','₽','overhead'],['software','Сервисы за месяц','₽','overhead'],['bank','Банк за месяц','₽','overhead'],['otherMonthly','Другие постоянные затраты','₽/мес.','overhead'],['volume','Продажи за месяц','шт.','overhead'],['otherUnit','Прочие затраты','₽/шт.','overhead']
];
export function blankProduct(){return {id:crypto.randomUUID(),name:'Новый товар',description:'',sku:'',productGroup:'',variantNote:'',variantNumber:'',barcode:'',stockTargets:{},packagingType:'box',measurements:{},marketplaceCategories:{},marketplaceCodes:{},platform:'WB · свой склад',printer:'Bambu Lab P2S Combo',material:'PLA',colorCode:'',values:{...Object.fromEntries(fields.map(([k])=>[k,null])),watts:200,tariff:5,yield:1,labels:1,outerLabels:1},shippingMode:'rubles',custom:[],price:null,target:30,tax:4,taxMode:'НПД',history:[]};}
export function calculate(p){
 const v=p.values, missing=[], invalid=[];
 const n=k=>{if(v[k]===null||v[k]===''||v[k]===undefined){missing.push(k);return 0;} if(!Number.isFinite(v[k])||v[k]<0){invalid.push(k);return 0;}return v[k];};
 const div=(a,b,k)=>{if(b<=0){if(!missing.includes(k))invalid.push(k);return 0;}return a/b;};
 const grams=n('grams'),kg=n('kgPrice'),mins=n('minutes'),y=n('yield'),hours=div(mins,60,'minutes');
 const material=div(grams*kg/1000,y,'yield');
 const amort=div(n('printerPrice'),n('printerLife'),'printerLife')*div(hours,y,'yield');
 const energy=n('watts')/1000*n('tariff')*div(hours,y,'yield');
 const labor=n('labor'),maint=n('maintenance'),components=n('components'),design=n('design'),defect=n('defect');
 if(defect>=100)invalid.push('defect');
 const raw=material+amort+energy+labor+maint+components+design;
 const defectCost=defect<100?raw/(1-defect/100)-raw:0;
 const count=n('capacity'),outer=div(n('outer'),count,'capacity');
 const outerLabelCount=div(n('outerLabels'),count,'capacity');
 const labelUnit=div(n('labelPack'),n('labelCount'),'labelCount'),numLabels=n('labels')+outerLabelCount;
 const labels=labelUnit*numLabels,lp=n('labelPrinter'),ll=n('labelLife');
 const printUnit=lp===0?0:div(lp,ll,'labelLife'),labelAmort=printUnit*numLabels;
 const outerPackagingCost=outer+outerLabelCount*(labelUnit+printUnit);
 const packaging=n('box')+outer+labels+labelAmort+div(n('bubblePrice'),n('bubbleYield'),'bubbleYield')+n('card')+n('tape');
 const monthly=n('rent')+n('software')+n('bank')+n('otherMonthly'),volume=n('volume');
 const overhead=(monthly?div(monthly,volume,'volume'):0)+n('otherUnit');
 const production=raw+defectCost,cost=production+packaging+overhead;
 for(const key of ['commission','acquiring','ads','deliveryPercent'])if(v[key]>100)invalid.push(key);
 for(const key of ['yield','capacity','labelCount','labels','outerLabels','bubbleYield','volume'])if(v[key]!==null&&!Number.isInteger(v[key]))invalid.push(key);
 const buy=n('buyout');if((v.buyout!==null&&buy<=0)||buy>100)invalid.push('buyout');const b=buy/100;
 const loss=n('loss');if(loss>100)invalid.push('loss');
 const percentShipping=p.shippingMode==='percent',wbShipping=p.shippingMode==='wb-total',aggregateShipping=percentShipping||wbShipping;
 const logistics=aggregateShipping?0:n('logistics'),reverse=aggregateShipping?0:n('reverse'),delivery=n('delivery'),accept=n('acceptance'),storage=n('storage'),penalties=n('penalties');
 const deliveryPct=percentShipping?n('deliveryPercent'):0,wbDelivery=wbShipping?n('wbDelivery'):0;
 const extra=p.custom.reduce((s,c)=>{if(c.amount===null){missing.push('custom:'+c.id);return s;}if(!Number.isFinite(c.amount)||c.amount<0){invalid.push('custom:'+c.id);return s;}return s+(c.mode==='percent'?0:c.amount);},0);
 const commission=n('commission'),acquiring=n('acquiring'),ads=n('ads');
 const pct=commission+acquiring+ads+deliveryPct+p.custom.filter(c=>c.mode==='percent').reduce((s,c)=>s+(c.amount||0),0);
 if(!Number.isFinite(p.target)||p.target<0||p.target>=100)invalid.push('target');
 const tax=Number(p.tax);if(!Number.isFinite(tax)||tax<0||tax>=100)invalid.push('tax');
 const platformFixed=wbDelivery+(b>0?(logistics+(1-b)*reverse)/b:0)+accept+storage+penalties;
 const salesFixed=platformFixed+(b>0?(1-b)/b*(production+packaging)*loss/100:0)+div(delivery,count,'capacity')+extra;
 const fixed=cost+salesFixed,rate=(pct+tax)/100;
 const price=Number(p.price)||0,profit=price*(1-rate)-fixed;
 const min=rate<1?fixed/(1-rate):null,targetRate=(Number(p.target)||0)/100;
 const target=rate+targetRate<1?fixed/(1-rate-targetRate):null;
 const platformFees=price*(commission+acquiring+deliveryPct)/100+platformFixed;
 const detailRows=[
 ['Материал',material],['Амортизация 3D-принтера',amort],['Электричество',energy],['Труд',labor],['Обслуживание',maint],['Комплектующие',components],['Разработка модели',design],['Резерв производственного брака',defectCost],
 ['Индивидуальная коробка',v.box??0],['Доля общей коробки FBO / коробки грузоместа WB',outer],['Этикетки',labels],['Амортизация принтера этикеток',labelAmort],['Пупырчатая плёнка',(v.bubblePrice??0)/(v.bubbleYield>0?v.bubbleYield:Infinity)],['Карточка приветствия',v.card??0],['Прочая упаковка',v.tape??0],
 ...['rent','software','bank','otherMonthly'].map(k=>[fields.find(f=>f[0]===k)[1]+' на изделие',volume>0?(v[k]??0)/volume:0]),['Прочие затраты на изделие',v.otherUnit??0],
 ['Доставка площадки',wbDelivery+price*deliveryPct/100+(b>0?(logistics+(1-b)*reverse)/b:0)],['Доставка партии до приёмки',delivery/(count>0?count:Infinity)],['Приёмка',accept],['Хранение',storage],['Штрафы и удержания',penalties],['Резерв потерь при невыкупе',b>0?(1-b)/b*(production+packaging)*loss/100:0],
 ['Комиссия площадки',price*commission/100],['Эквайринг',price*acquiring/100],['Реклама',price*ads/100],
 ...p.custom.map(c=>[c.name,c.mode==='percent'?price*(c.amount||0)/100:c.amount||0]),['Налог',price*tax/100]
 ];
 const detailKeys=['grams','printerPrice','watts','labor','maintenance','components','design','defect','box','outer','labelPack','labelPrinter','bubblePrice','card','tape','rent','software','bank','otherMonthly','otherUnit','logistics','delivery','acceptance','storage','penalties','loss','commission','acquiring','ads',...p.custom.map(c=>'custom:'+c.id),'tax'];
 detailRows.forEach((row,i)=>row.push(detailKeys[i]));
 return {detailRows,platformFees,platformPayout:price-platformFees,commissionCost:price*commission/100,deliveryCost:wbDelivery+price*deliveryPct/100+(b>0?(logistics+(1-b)*reverse)/b:0),totalExpenses:fixed+price*rate,totalExpensesPercent:price?(fixed+price*rate)/price*100:null,costPercent:price?cost/price*100:null,platformPercent:price?platformFees/price*100:null,missing:[...new Set(missing)],invalid:[...new Set(invalid)],production,packaging,outerBoxCost:outer,outerPackagingCost,overhead,cost,salesFixed,fixed,rate,min,target,profit,price,margin:price?profit/price*100:null,markup:cost? (price-cost)/cost*100:null,roi:fixed?profit/fixed*100:null,tax:price*tax/100,fees:price*pct/100,payout:price*(1-pct/100)-salesFixed,monthlyProfit:volume?profit*volume:null,breakVolume:price*(1-rate)-(fixed-(volume?monthly/volume:0))>0?monthly/(price*(1-rate)-(fixed-(volume?monthly/volume:0))):null,rows:[['Материал',material],['Амортизация 3D-принтера',amort],['Электричество',energy],['Труд',labor],['Обслуживание',maint],['Комплектующие и разработка',components+design],['Резерв брака',defectCost],['Упаковка и этикетки',packaging],['Накладные',overhead],['Доставка, невыкуп и прочее',salesFixed]]};
}
export function createTemplate(p,name){
 const title=name.trim();if(!title)throw Error('Введите имя шаблона');
 const inputs=structuredClone(p);delete inputs.id;delete inputs.name;delete inputs.description;delete inputs.hashtags;delete inputs.sku;delete inputs.labelPdf;delete inputs.listingDrafts;delete inputs.sharedListingChanges;delete inputs.productGroup;delete inputs.variantNote;delete inputs.variantNumber;delete inputs.barcode;delete inputs.history;delete inputs.stockTargets;delete inputs.measurements;delete inputs.marketplaceCategories;delete inputs.marketplaceCodes;delete inputs.printModel;delete inputs.plateCapacity;
 delete inputs.marketplaceCardPrices;
 return {id:crypto.randomUUID(),name:title,inputs};
}
export function applyTemplate(p,t){return {...p,...structuredClone(t.inputs),id:p.id,name:p.name,description:p.description,hashtags:p.hashtags,sku:p.sku,labelPdf:p.labelPdf,listingDrafts:p.listingDrafts,productGroup:p.productGroup,variantNote:p.variantNote,variantNumber:p.variantNumber,barcode:p.barcode,stockTargets:p.stockTargets,measurements:p.measurements,marketplaceCategories:p.marketplaceCategories,marketplaceCodes:p.marketplaceCodes,printModel:p.printModel,plateCapacity:p.plateCapacity,history:p.history};}
export function validateDB(x){
 if(x?.catalogueCards!==undefined){if(!x.catalogueCards||typeof x.catalogueCards!=='object'||Array.isArray(x.catalogueCards))throw Error('Некорректные сведения о карточках');for(const [market,snapshot] of Object.entries(x.catalogueCards))if(!['wb','ozon'].includes(market)||!snapshot||!Array.isArray(snapshot.skus)||snapshot.skus.some(sku=>typeof sku!=='string')||typeof snapshot.complete!=='boolean'||typeof snapshot.updatedAt!=='string')throw Error('Некорректный снимок карточек');}

 if(!x||x.schema!==1||typeof x.id!=='string'||!Array.isArray(x.products)||!x.products.length||x.products.length>1000)throw Error('Неверный формат базы или версия файла');
 validatePrintQueue(x);validateExpensesDatabase(x);validatePrinters(x);
 x.stockAdditions??=[];if(!Array.isArray(x.stockAdditions)||x.stockAdditions.length>100000)throw Error('Некорректный журнал пополнений');for(const r of x.stockAdditions)if(!r||typeof r.id!=='string'||typeof r.createdAt!=='string'||!['sending','accepted','confirmed','unknown','rejected','resolved'].includes(r.status)||!['before','quantity','after'].every(k=>Number.isSafeInteger(r[k])&&r[k]>=0&&r[k]<=1000000)||r.quantity<1||(r.operation!==undefined&&!['increase','decrease'].includes(r.operation))||(r.reason!==undefined&&(typeof r.reason!=='string'||r.reason.length>200))||r.before+(r.operation==='decrease'?-r.quantity:r.quantity)!==r.after||!r.target||!['wb','ozon'].includes(r.target.market)||typeof r.target.sku!=='string'||typeof r.target.warehouse!=='string'||!Number.isSafeInteger(r.target.warehouseId)||r.target.warehouseId<=0||(r.target.market==='wb'&&(!Number.isSafeInteger(r.target.chrtId)||r.target.chrtId<=0)))throw Error('Повреждён журнал пополнения');
 x.priceSnapshots??=[];if(!Array.isArray(x.priceSnapshots)||x.priceSnapshots.length>2)throw Error('Некорректный кэш цен');const priceMarkets=new Set();for(const snapshot of x.priceSnapshots){if(!snapshot||!['wb','ozon'].includes(snapshot.market)||priceMarkets.has(snapshot.market)||typeof snapshot.updatedAt!=='string'||!Array.isArray(snapshot.rows)||snapshot.rows.length>100000)throw Error('Некорректный снимок цен');priceMarkets.add(snapshot.market);const skus=new Set();for(const row of snapshot.rows){if(!row||row.market!==snapshot.market||typeof row.sku!=='string'||!row.sku||skus.has(row.sku)||typeof row.name!=='string'||typeof row.currency!=='string'||!['base','price','discount','minimum'].every(k=>row[k]===null||Number.isFinite(row[k])&&row[k]>=0)||!row.raw||typeof row.raw!=='object'||Array.isArray(row.raw)||(row.market==='wb'&&(!Number.isSafeInteger(row.id)||row.id<=0))||(row.market==='ozon'&&typeof row.id!=='string'))throw Error('Повреждена строка цен');if(row.submission&&(!['sending','accepted','confirmed','rejected','unknown'].includes(row.submission.status)||typeof row.submission.at!=='string'||!row.submission.expected||!['base','price','discount','minimum'].every(k=>row.submission.expected[k]===null||Number.isFinite(row.submission.expected[k])&&row.submission.expected[k]>=0)))throw Error('Повреждено изменение цены');skus.add(row.sku);}}
 if(!('stockSnapshots' in x))x.stockSnapshots=[];
 if(!Array.isArray(x.stockSnapshots)||x.stockSnapshots.length>4)throw Error('Некорректные остатки складов');const stockSources=new Set();for(const snapshot of x.stockSnapshots){if(!snapshot||!['wb-fbs','wb-fbw','ozon-fbs','ozon-fbo'].includes(snapshot.source)||stockSources.has(snapshot.source)||typeof snapshot.updatedAt!=='string'||!Array.isArray(snapshot.rows)||snapshot.rows.length>100000)throw Error('Некорректный снимок остатков');stockSources.add(snapshot.source);for(const row of snapshot.rows)if(!row||!['sku','name','barcode','warehouse'].every(k=>typeof row[k]==='string')||!['available','reserved','toCustomer','fromCustomer'].every(k=>row[k]===null||Number.isFinite(row[k])))throw Error('Повреждён остаток склада');}
 if(!('listingTemplates' in x))x.listingTemplates=[];
 if(!Array.isArray(x.listingTemplates)||x.listingTemplates.length>1000)throw Error('Некорректные шаблоны карточек');const listingTemplateIds=new Set();for(const t of x.listingTemplates){if(!t||typeof t.id!=='string'||listingTemplateIds.has(t.id)||!['wb','ozon'].includes(t.market)||typeof t.name!=='string'||!t.name.trim()||t.name.length>150||!(t.categoryId>0)||!t.draft||t.draft.mode!=='create'||typeof t.draft.body!=='string'||t.draft.body.length>2000000||!Array.isArray(t.draft.templateFieldKeys)||t.draft.templateFieldKeys.length>50000||!t.draft.templateFieldKeys.every(k=>typeof k==='string')||(t.draft.attributeSchema!==undefined&&(!Array.isArray(t.draft.attributeSchema)||t.draft.attributeSchema.length>10000)))throw Error('Повреждён шаблон карточки');const b=JSON.parse(t.draft.body),item=t.market==='wb'?b?.[0]?.variants?.[0]:b?.items?.[0];if(!item||typeof item!=='object'||(t.market==='ozon'&&!(t.typeId>0)))throw Error('Повреждены поля шаблона карточки');listingTemplateIds.add(t.id);}
 validateAnalytics(x.ozonAnalytics);
 validateOzonPromotion(x.ozonPromotion);
 if(!('orderSnapshots' in x))x.orderSnapshots=[];
 if(!Array.isArray(x.orderSnapshots)||x.orderSnapshots.length>4)throw Error('Некорректный кэш заказов');const orderSources=new Set();for(const snapshot of x.orderSnapshots){if(!snapshot||!['wb-fbs','wb-fbw','ozon-fbs','ozon-fbo'].includes(snapshot.source)||orderSources.has(snapshot.source)||!['from','to','updatedAt'].every(key=>typeof snapshot[key]==='string')||!Array.isArray(snapshot.rows)||snapshot.rows.length>100000)throw Error('Некорректный снимок заказов');orderSources.add(snapshot.source);const ids=new Set();for(const row of snapshot.rows){if(!row||row.source!==snapshot.source||!['id','orderId','sku','name','orderedAt','eventAt','shipmentAt','currency','status','substatus','rawStatus'].every(k=>typeof row[k]==='string'&&row[k].length<10000)||ids.has(row.id)||!Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>1000000||(row.price!==null&&(!Number.isFinite(row.price)||row.price<0)))throw Error('Некорректная строка заказа');ids.add(row.id);}}
 if(!('filamentStock' in x))x.filamentStock=[];
 if(!Array.isArray(x.filamentStock)||x.filamentStock.length>10000)throw Error('Некорректные остатки филамента');const filamentIds=new Set(),filamentCodes=new Set();for(const row of x.filamentStock){if(row&&row.material===undefined)row.material='';if(row){row.colorName??='';row.originalColorName??='';row.minimumSpools??=null;row.purchaseSpools??=null;row.purchasedQuantity??=0;if(row.normalSpools===undefined)row.normalSpools=Number.isSafeInteger(row.minimumSpools)&&Number.isSafeInteger(row.purchaseSpools)?Math.min(1000000,row.minimumSpools+row.purchaseSpools):null;}if(!row||typeof row.id!=='string'||filamentIds.has(row.id)||row.material!==''&&!filamentTypes.includes(row.material)||typeof row.colorName!=='string'||row.colorName.length>120||typeof row.originalColorName!=='string'||row.originalColorName.length>120||typeof row.colorCode!=='string'||!row.colorCode.trim()||row.colorCode.length>100||filamentCodes.has(row.material+':'+row.colorCode.trim().toLocaleLowerCase())||!Number.isSafeInteger(row.purchasedQuantity)||row.purchasedQuantity<0||row.purchasedQuantity>1000000||!Number.isSafeInteger(row.quantity)||row.quantity<0||row.quantity>1000000||!(row.minimumSpools===null||Number.isSafeInteger(row.minimumSpools)&&row.minimumSpools>=0&&row.minimumSpools<=1000000)||!(row.normalSpools===null||Number.isSafeInteger(row.normalSpools)&&row.normalSpools>=1&&row.normalSpools<=1000000)||!(row.purchaseSpools===null||Number.isSafeInteger(row.purchaseSpools)&&row.purchaseSpools>=1&&row.purchaseSpools<=1000000))throw Error('Повреждена запись остатков филамента');filamentIds.add(row.id);filamentCodes.add(row.material+':'+row.colorCode.trim().toLocaleLowerCase());}
 if(!('sales' in x))x.sales=[];
 if(!Array.isArray(x.sales)||x.sales.length>100000)throw Error('Некорректный журнал продаж');const saleIds=new Set();for(const sale of x.sales){if(!sale||typeof sale.id!=='string'||saleIds.has(sale.id)||typeof sale.productId!=='string'||typeof sale.productName!=='string'||typeof sale.sku!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(sale.date)||!['wb','ozon','other'].includes(sale.market)||!Number.isSafeInteger(sale.quantity)||sale.quantity<1||!Number.isFinite(sale.unitPrice)||sale.unitPrice<0||sale.unitPrice>1e12||[sale.payout,sale.costPerUnit].some(value=>value!==null&&(!Number.isFinite(value)||value<0||value>1e12)))throw Error('Повреждена запись продажи');saleIds.add(sale.id);}
 if(!('templates' in x))x.templates=[];
 if(!Array.isArray(x.templates)||x.templates.length>1000)throw Error('Некорректный список шаблонов');
 const templateIds=new Set();
 for(const t of x.templates){
  if(!t||typeof t.id!=='string'||templateIds.has(t.id)||typeof t.name!=='string'||!t.name.trim()||!t.inputs||typeof t.inputs!=='object')throw Error('Некорректный шаблон');
  templateIds.add(t.id);
  const checked=applyTemplate(blankProduct(),t);
  validateDB({schema:1,id:'template-check',products:[checked],templates:[]});
  t.inputs=createTemplate(checked,t.name).inputs;
 }
 const ids=new Set();
 for(const p of x.products){if(!p||typeof p.id!=='string'||ids.has(p.id)||typeof p.name!=='string'||!p.values||!Array.isArray(p.custom)||!Array.isArray(p.history))throw Error('Повреждена карточка товара');ids.add(p.id);if(p.description!==undefined&&typeof p.description!=='string')throw Error('Некорректное описание товара');if(typeof p.description==='string')p.description=normalizeDescriptionBreaks(p.description);
 if(p.listingDrafts!==undefined){if(!p.listingDrafts||typeof p.listingDrafts!=='object'||Array.isArray(p.listingDrafts))throw Error('Некорректные черновики карточек');for(const [market,draft] of Object.entries(p.listingDrafts)){if(!['wb','ozon'].includes(market)||!draft||!['create','update'].includes(draft.mode)||typeof draft.body!=='string'||(draft.photoURLs!==undefined&&(!Array.isArray(draft.photoURLs)||draft.photoURLs.some(url=>typeof url!=='string'))))throw Error('Некорректный черновик карточки');if(draft.photos!==undefined&&(!Array.isArray(draft.photos)||draft.photos.some(photo=>!photo||!['local','remote'].includes(photo.kind)||typeof photo.url!=='string'||(photo.kind==='local'&&['fileId','name','category','createdAt'].some(key=>typeof photo[key]!=='string')))))throw Error('Некорректные фотографии черновика');if(draft.attributeSchema!==undefined&&(!Array.isArray(draft.attributeSchema)||draft.attributeSchema.some(def=>!def||typeof def.id!=='number'||typeof def.name!=='string')))throw Error('Некорректные характеристики черновика');}}
 if(p.labelPdf!=null&&(typeof p.labelPdf.name!=='string'||typeof p.labelPdf.data!=='string'||p.labelPdf.data.length>2800000||!/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(p.labelPdf.data)))throw Error('Некорректный PDF этикетки');
 if(p.plateCapacity!==undefined&&(!Number.isInteger(p.plateCapacity)||p.plateCapacity<1||p.plateCapacity>100))throw Error('Некорректная вместимость пластины');
 if(p.printModel!==undefined&&(!p.printModel||typeof p.printModel!=='object'||!['ownerId','fileId'].every(k=>typeof p.printModel[k]==='string'&&p.printModel[k].length>0&&p.printModel[k].length<200)))throw Error('Некорректная модель печати');
 p.packagingType??='box';if(!['box','bag'].includes(p.packagingType))throw Error('Некорректный тип упаковки');
 p.measurements??={};if(typeof p.measurements!=='object'||Array.isArray(p.measurements))throw Error('Некорректные размеры товара');for(const part of ['product','packaged']){const dimensions=p.measurements[part];if(dimensions!==undefined&&(!dimensions||typeof dimensions!=='object'||Array.isArray(dimensions)))throw Error('Некорректные размеры товара');for(const key of ['width','height','depth']){const value=dimensions?.[key];if(value!=null&&!(typeof value==='number'&&Number.isFinite(value)&&value>=0))throw Error('Некорректные размеры товара');}}for(const key of ['productWeight','packagingWeight']){const value=p.measurements[key];if(value!=null&&!(typeof value==='number'&&Number.isFinite(value)&&value>=0))throw Error('Некорректный вес товара');}
 if(p.marketplaceLogistics!==undefined){
  const logistics=p.marketplaceLogistics;
  if(!logistics||typeof logistics!=='object'||Array.isArray(logistics))throw Error('Некорректные параметры логистики');
  for(const [market,settings] of Object.entries(logistics)){
   if(!['wb','ozon'].includes(market)||!settings||typeof settings!=='object'||Array.isArray(settings))throw Error('Некорректные параметры логистики');
   for(const [key,value] of Object.entries(settings)){
    if(!(market==='ozon'?['handling','delivery','buyout','fbs','fbo','fbsToSortingCenter','fboInbound','commission','commissionFbo','commissionFbs','acquiring']:['handling','delivery','buyout','commission','acquiring','dispatchHours','commissionOverride','deliveryOverride']).includes(key)||(value!==null&&(!Number.isFinite(value)||value<0||(['buyout','commission','commissionFbo','commissionFbs','acquiring','commissionOverride'].includes(key)&&value>100))))throw Error('Некорректное значение логистики');
   }
  }
 }
 if(p.marketplaceProfit!==undefined){
  const profit=p.marketplaceProfit;
  if(!profit||typeof profit!=='object'||Array.isArray(profit)||Object.entries(profit).some(([key,value])=>!['wbFbs','wbFbw','ozonFbs','ozonFbo'].includes(key)||!Number.isFinite(value)))throw Error('Некорректная прибыль маркетплейса');
 }
 if(p.marketplaceCardPrices!==undefined){
  if(!p.marketplaceCardPrices||typeof p.marketplaceCardPrices!=='object'||Array.isArray(p.marketplaceCardPrices))throw Error('Некорректные цены карточки');
  const validPrice=value=>value===null||Number.isFinite(value)&&value>=0;
  for(const [market,row] of Object.entries(p.marketplaceCardPrices)){
   if(!row||typeof row.sku!=='string'||!row.sku.trim()||!validPrice(row.sale))throw Error('Некорректные цены карточки');
   if(market==='wb'&&validPrice(row.base)&&typeof row.differentSizePrices==='boolean')continue;
   if(market==='ozon'&&validPrice(row.minimum))continue;
   throw Error('Некорректные цены карточки');
  }
 }
 p.marketplaceCodes??={};if(!p.marketplaceCodes||typeof p.marketplaceCodes!=='object'||Array.isArray(p.marketplaceCodes))throw Error('Некорректные коды товара');for(const market of ['wb','ozon']){const codes=p.marketplaceCodes[market];if(codes!==undefined&&(!codes||typeof codes!=='object'||Array.isArray(codes)))throw Error('Некорректные коды товара');for(const key of ['tnved','okpd2'])if(codes?.[key]!==undefined&&typeof codes[key]!=='string')throw Error('Коды товара должны быть текстом');}
 p.marketplaceCategories??={};if(typeof p.marketplaceCategories!=='object'||Array.isArray(p.marketplaceCategories))throw Error('Некорректные категории товара');for(const market of ['wb','ozon']){const category=p.marketplaceCategories[market];if(category!=null&&(!category||typeof category!=='object'||!Number.isSafeInteger(category.id)||category.id<=0||typeof category.label!=='string'||(category.typeId!=null&&(!Number.isSafeInteger(category.typeId)||category.typeId<=0))))throw Error('Некорректная категория товара');}
 p.stockTargets??={};if(typeof p.stockTargets!=='object'||Array.isArray(p.stockTargets))throw Error('Некорректные нормы остатков');for(const market of ['wb','ozon']){const rule=p.stockTargets[market];if(rule!==undefined&&(!rule||typeof rule!=='object'||!['minimum','normal'].every(k=>rule[k]===null||Number.isSafeInteger(rule[k])&&rule[k]>=0&&rule[k]<=1000000)))throw Error('Некорректные нормы остатков');}
 for(const key of ['productGroup','variantNote','variantNumber','barcode']){if(!(key in p))p[key]='';if(typeof p[key]!=='string')throw Error('Некорректные данные группы или варианта');}
 ensureMarketplaces(p);
 for(const key of ['wb','ozon']){const m=p.marketplaces[key];if(!m||['price','payout','tax'].some(k=>m[k]!==null&&!(typeof m[k]==='number'&&Number.isFinite(m[k])&&m[k]>=0)))throw Error('Некорректные суммы маркетплейса');}
 if(!('colorCode' in p))p.colorCode='';
 if(typeof p.colorCode!=='string')throw Error('Некорректный код цвета');
 if(p.filamentSlots===undefined)p.filamentSlots=[{filamentId:'',code:p.colorCode,material:'',colorName:'',originalColorName:''},...Array.from({length:2},()=>({filamentId:'',code:'',material:'',colorName:'',originalColorName:''}))];if(!Array.isArray(p.filamentSlots)||p.filamentSlots.length!==3||p.filamentSlots.some(slot=>!slot||!['filamentId','code','material','colorName','originalColorName'].every(k=>typeof slot[k]==='string'&&slot[k].length<=500)))throw Error('Некорректные цвета материала');
 if(!('shippingMode' in p))p.shippingMode='rubles';
 if(!['rubles','percent','wb-total'].includes(p.shippingMode))throw Error('Некорректный режим доставки');
 if(!('wbDelivery' in p.values))p.values.wbDelivery=null;
 if(!('deliveryPercent' in p.values))p.values.deliveryPercent=null;
 for(const [k] of fields){if(!(k in p.values)||!(p.values[k]===null||(typeof p.values[k]==='number'&&Number.isFinite(p.values[k])&&p.values[k]>=0)))throw Error('Некорректное поле '+k);}
 for(const c of p.custom){if(typeof c.id!=='string'||typeof c.name!=='string'||!['unit','percent'].includes(c.mode)||!(c.amount===null||(typeof c.amount==='number'&&Number.isFinite(c.amount)&&c.amount>=0)))throw Error('Некорректная дополнительная статья');}
 if((p.tax!=null&&(!Number.isFinite(p.tax)||p.tax<0||p.tax>=100))||!(p.price===null||(typeof p.price==='number'&&p.price>=0))||typeof p.target!=='number'||p.target<0||p.target>=100)throw Error('Некорректные параметры цены или налога');
 }
 return x;
}

export function ensureMarketplaces(p){
 if(!p.marketplaces){const active=p.platform?.startsWith('Ozon')?'ozon':'wb';p.marketplaces={wb:{price:null,payout:null,tax:null},ozon:{price:null,payout:null,tax:null}};p.marketplaces[active].price=p.price??null;}
 return p.marketplaces;
}
export function calculateManual(p){
 const neutral=structuredClone(p);for(const [key,,,group] of fields)if(group==='sales')neutral.values[key]=0;neutral.values.buyout=100;neutral.shippingMode='rubles';neutral.custom=[];neutral.price=0;neutral.tax=0;neutral.target=0;
 const base=calculate(neutral),missing=[...base.missing],invalid=[...base.invalid];
 const extra=p.custom.filter(c=>c.mode==='unit').reduce((sum,c)=>{if(c.amount===null){missing.push('custom:'+c.id);return sum;}if(!Number.isFinite(c.amount)||c.amount<0){invalid.push('custom:'+c.id);return sum;}return sum+c.amount;},0);
 const cost=base.cost+extra,marketplaces=ensureMarketplaces(p),markets={};
 for(const key of ['wb','ozon']){const input=marketplaces[key],complete=['price','payout','tax'].every(k=>typeof input[k]==='number'&&Number.isFinite(input[k])&&input[k]>=0);const profit=complete&&!invalid.length?input.payout-input.tax-cost:null;markets[key]={...input,profit,margin:profit!==null&&input.price>0?profit/input.price*100:null,partial:!!missing.length};}
 const active=markets[p.platform?.startsWith('Ozon')?'ozon':'wb'];
 const detailRows=base.detailRows.filter(row=>fields.find(f=>f[0]===row[2])?.[3]!=='sales'&&!['tax'].includes(row[2]));
 detailRows.push(...p.custom.filter(c=>c.mode==='unit').map(c=>[c.name,c.amount||0,'custom:'+c.id]));
 return {...base,cost,costWithoutOuterBox:Math.max(0,cost-base.outerPackagingCost),detailRows,missing:[...new Set(missing)],invalid:[...new Set(invalid)],markets,profit:active.profit,price:active.price,tax:active.tax,margin:active.margin,rows:base.rows.filter(([name])=>name!=='Доставка, невыкуп и прочее').concat([['Дополнительные затраты',extra]])};
}

export function productCostsBySku(products,sku){const key=String(sku||'').trim();if(!key)return [];return products.filter(product=>String(product.sku||'').trim()===key).map(product=>{const result=calculateManual(structuredClone(product));return {id:product.id,productURLs:Object.fromEntries(Object.entries(product.listingDrafts||{}).map(([market,draft])=>[market,draft.productURL||''])),name:product.name,sku:product.sku,cost:result.invalid.length?null:result.cost,missing:result.missing.length,invalid:result.invalid.length,rows:result.rows};});}

export function loadedListingForSku(products,sku,market){const key=String(sku||'').trim();if(!key||!['wb','ozon'].includes(market))return null;const matches=[];for(const product of products){const draft=product.listingDrafts?.[market];if(draft?.mode!=='update')continue;try{const body=JSON.parse(draft.body),item=market==='wb'?body[0]:body.items?.[0];if(String(item?.[market==='wb'?'vendorCode':'offer_id']||'').trim()===key)matches.push({ownerId:product.id,market,title:item.title||item.name||key,loadedAt:draft.loadedAt||''});}catch{}}return matches.sort((a,b)=>b.loadedAt.localeCompare(a.loadedAt))[0]||null;}

export const variantColors={'Белый':'white','Черный':'black','Серый':'gray','Красный':'red','Зеленый':'green'};
export function variantSkuPrefix(sku){const value=String(sku||'').trim(),index=value.lastIndexOf('_');return value?(index<0?value+'_':value.slice(0,index+1)):'';}
export function variantSkuForColor(sku,color){const key=String(color||'').trim().toLocaleLowerCase('ru').replaceAll('ё','е'),entry=Object.entries(variantColors).find(([name])=>name.toLocaleLowerCase('ru')===key);return entry?variantSkuPrefix(sku)+entry[1]:null;}

export function productLabelPrompt(p){return `${p.name||''}\nВариант ${p.variantNumber||''}. Цвет: ${p.variantNote||''}\n${p.sku||''}\n${p.barcode||''}`;}

export function paginateProductGroups(products,pageSize=20){const groups=new Map();for(const product of products){const key=product.productGroup?.trim()?'group:'+product.productGroup:'product:'+product.id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(product);}const pages=[];let page=[];for(const group of groups.values()){if(page.length&&page.length+group.length>pageSize){pages.push(page);page=[];}page.push(...group);if(page.length>=pageSize){pages.push(page);page=[];}}if(page.length)pages.push(page);return pages.length?pages:[[]];}

export function catalogueProductBatches(products,size=20){const compare=(a,b)=>String(a||'').localeCompare(String(b||''),'ru',{numeric:true,sensitivity:'base'});return paginateProductGroups([...products].sort((a,b)=>compare(a.productGroup||a.sku,b.productGroup||b.sku)||compare(a.sku,b.sku)||compare(a.id,b.id)),size);}

export function normalizeDescriptionBreaks(text){return text.replace(/<br\s*\/?\s*>/gi,'\n');}

export function savedListingDescription(products,sku){
 const key=String(sku||'').trim();if(!key)return null;const matches=[];
 for(const product of products)for(const market of ['wb','ozon']){const draft=product.listingDrafts?.[market];if(draft?.mode!=='update')continue;try{const body=JSON.parse(draft.body),item=market==='wb'?body?.[0]:body?.items?.[0];if(String(item?.[market==='wb'?'vendorCode':'offer_id']||'').trim()!==key)continue;let description=typeof item.description==='string'?item.description:'';
  if(!description.trim()&&market==='ozon'){const ids=new Set([4191,...(draft.attributeSchema||[]).filter(a=>/описание|аннотация/i.test(a.name)).map(a=>Number(a.id))]);description=(item.attributes||[]).filter(a=>ids.has(Number(a.id))).flatMap(a=>a.values||[]).map(v=>typeof v.value==='string'?v.value:'').filter(Boolean).join('\n');}
  if(description.trim())matches.push({description:normalizeDescriptionBreaks(description),market,loadedAt:draft.loadedAt||''});
 }catch{}}
 return matches.sort((a,b)=>b.loadedAt.localeCompare(a.loadedAt))[0]||null;
}
