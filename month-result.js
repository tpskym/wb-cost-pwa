import {financeReports,priceList,profitReport,taxRate,pendingReason} from './daily-finance.js?v=0.2.546';

const sum=(rows,key)=>rows.reduce((n,r)=>n+r[key],0);
const valid=Number.isSafeInteger;
const average=(net,quantity)=>quantity>0&&net!=null?Math.round(net/quantity):null;
const fields=['credit','held','gross','quantity','cost','tax','net','ads','beforeAds','perUnit','adjustment','refunds','cpc','beforeCpc'];
const blank=()=>Object.fromEntries(fields.map(key=>[key,null]));

function finish(result){
 result.gross=result.credit-result.held;
 result.net=result.gross-result.cost-result.tax;
 result.beforeAds=result.ads==null?null:result.net+result.ads;
 result.beforeCpc=result.net+(result.cpc??0);
 result.perUnit=average(result.net,result.quantity);
 return result;
}

// The settlement does not identify a SKU for every fee. Allocate the market's
// post-tax pool for the whole interval, including days with no purchases.
// Rounding cumulative shares keeps even negative totals exact to the kopeck.
function distribute(market,result,articles){
 const rows=[...articles.values()].sort((a,b)=>a.article.localeCompare(b.article,'ru'));
 const active=rows.filter(r=>r.quantity>0);
 const basis=active.every(r=>r.sellerAmount>0&&valid(r.sellerAmount))?'sellerAmount':'quantity';
 const denominator=sum(active,basis);
 const pool=result.net+result.cost;
 let weight=0,allocated=0;
 for(const row of rows){
  if(row.quantity>0)weight+=row[basis];
  const cumulative=weight===denominator?pool:Math.round(pool*(weight/denominator));
  const share=row.quantity>0?cumulative-allocated:0;
  row.net=share-row.cost;
  row.perUnit=average(row.net,row.quantity);
  row.weightBasis=row.quantity<=0?'none':basis==='sellerAmount'?'seller':'quantity';
  allocated+=share;
 }
 if(!denominator&&pool)rows.push({market,article:'Без выкупов',quantity:0,cost:0,net:pool,perUnit:null,weightBasis:'none'});
 return rows;
}

function articleRow(articles,market,article){
 if(!articles.has(article))articles.set(article,{market,article,quantity:0,cost:0,sellerAmount:0});
 return articles.get(article);
}

export function monthResult(data,keys,dates,returns){
 const selected=[...new Set(dates)].sort();
 const markets=[...(keys.wbToken?['wb']:[]),...(keys.ozonKey?['ozon']:[])];
 const report=profitReport(data,keys,selected,{includeBuyouts:true});
 const source=financeReports(data,keys);
 const prices=priceList(data).prices;
 const rows=report.rows.filter(row=>valid(row.net));
 const warnings=[];
 const out={wb:keys.wbToken?blank():null,ozon:keys.ozonKey?blank():null,total:blank(),
  warnings,complete:false,covered:rows.length,days:selected.length,items:[],charges:[]};
 if(!markets.length)warnings.push('Подключите кабинет WB или Ozon.');
 if(!selected.length)warnings.push('Нет закрытых дней.');
 const missed=report.rows.filter(row=>row.net==null);
 if(missed.length){
  warnings.push('В расчёт вошли только общие дни с полными данными. Пропущено '+missed.length+' дн. '+[...new Set(missed.map(pendingReason))].join(' · '));
 }
 if(!rows.length)return out;
 if(keys.wbToken&&!Array.isArray(returns))warnings.push('Возвраты WB не загружены. Итог предварительный, без поправки на возвраты WB.');
 if(keys.ozonKey&&rows.some(r=>r.refundPending))warnings.push('Проверьте возвраты Ozon. Часть операций не сопоставлена с выкупами.');
 let skipped=0;
 for(const market of markets){
  const wb=market==='wb',articles=new Map();
  const result={credit:0,held:0,cost:0,tax:0,quantity:0,refunds:0,
   ads:wb?null:0,cpc:wb?null:0,adjustment:0};
  for(const row of rows){
   const day=row.day,record=source[market].get(day);
   const credit=row[market+'Credit'],held=row[market+'Held'];
   result.credit+=credit;
   result.held+=held;
   let cost=0;
   for(const line of row.purchases[market]){
    const item=articleRow(articles,market,line.article);
    item.quantity+=line.quantity;
    item.cost+=line.quantity*line.price;
    item.sellerAmount=item.sellerAmount==null||line.sellerAmount==null?null:item.sellerAmount+line.sellerAmount;
    cost+=line.quantity*line.price;
   }
   result.cost+=cost;
   // Match the existing daily joint-tax rounding, including residual kopecks.
   result.tax+=credit-held-cost-row[market+'Net'];
   if(wb){
    let paid=0;
    for(const refund of Array.isArray(returns)?returns:[]){
     if(refund.day!==day)continue;
     const price=prices.get(refund.article);
     if(!refund.matched||!valid(price)||!valid(refund.quantity)||refund.quantity<=0||!valid(refund.paid)||refund.paid<0){
      skipped++;
      continue;
     }
     const item=articleRow(articles,market,refund.article);
     item.quantity-=refund.quantity;
     item.sellerAmount=null;
     item.cost-=price*refund.quantity;
     result.cost-=price*refund.quantity;
     result.refunds+=refund.quantity;
     paid+=refund.paid;
    }
    result.tax-=Math.round(paid*taxRate/100);
   }else{
    // financeReports has already removed these units on their sale dates.
    result.refunds+=record.returned??0;
   }
   for(const {label,amount,group} of record.rows??[]){
    if(amount<0)out.charges.push({market,day,label,amount});
    if(wb){
     if(label==='Корректировка вознаграждения WB')result.adjustment+=amount;
    }else{
     const click=/оплата за клик|\bcpc\b/i.test(label);
     if(click)result.cpc-=amount;
     if(click||group==='promotion')result.ads-=amount;
    }
   }
  }
  result.quantity=sum([...articles.values()],'quantity');
  if(wb&&(!Array.isArray(returns)||skipped))result.refunds=null;
  out[market]=finish(result);
  out.items.push(...distribute(market,result,articles));
 }
 if(skipped)warnings.push('Возвраты WB без подтверждённой пары или себестоимости не корректировали результат. Операций — '+skipped+'.');
 const parts=markets.map(m=>out[m]);
 const total={cpc:out.ozon?.cpc??null};
 for(const key of ['credit','held','cost','tax','quantity','refunds','ads','adjustment']){
  total[key]=parts.some(p=>p[key]==null)?null:sum(parts,key);
 }
 out.total=finish(total);
 out.charges.sort((a,b)=>a.amount-b.amount);
 out.complete=!warnings.length;
 return out;
}
