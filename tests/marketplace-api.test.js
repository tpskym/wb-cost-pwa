import {test} from 'node:test';
import assert from 'node:assert/strict';
import {marketRequest,redact,listBody,blankListing,wbUpdateDraft,ozonUpdateDraft,validateListing} from '../marketplace-api.js';
const credentials={wbToken:'wb-secret-token-1234567890',ozonKey:'ozon-secret-key-1234567890',ozonClient:'12345'};
test('direct requests use fixed official hosts and separate authentication headers without cookies',async()=>{for(const market of ['wb','ozon']){let call;await marketRequest(market,'list',credentials,listBody(market),async(url,options)=>{call={url,options};return new Response('{"cards":[]}');});assert.ok(call.url.startsWith(market==='wb'?'https://content-api.wildberries.ru/':'https://api-seller.ozon.ru/'));assert.equal(call.options.credentials,'omit');assert.equal(call.options.cache,'no-store');assert.equal(call.options.redirect,'error');assert.equal(call.options.method,'POST');assert.equal(call.options.headers.Authorization,market==='wb'?credentials.wbToken:undefined);assert.equal(call.options.headers['Api-Key'],market==='ozon'?credentials.ozonKey:undefined);assert.ok(!call.options.body.includes(credentials.wbToken));assert.ok(!call.options.body.includes(credentials.ozonKey));}});
test('missing keys and unsupported operations never send requests',async()=>{let count=0;const fetcher=async()=>{count++;return new Response('{}');};await assert.rejects(()=>marketRequest('wb','list',{}, {},fetcher));await assert.rejects(()=>marketRequest('ozon','list',{ozonKey:'key'}, {},fetcher));await assert.rejects(()=>marketRequest('wb','https://example.org',credentials,{},fetcher));assert.equal(count,0);});
test('failed mutations are not automatically retried and do not reveal keys',async()=>{let count=0;await assert.rejects(()=>marketRequest('wb','update',credentials,[],async()=>{count++;return new Response(JSON.stringify({message:'error '+credentials.wbToken}),{status:429});}),error=>!error.message.includes(credentials.wbToken)&&error.message.includes('429'));assert.equal(count,1);await assert.rejects(()=>marketRequest('ozon','create',credentials,{},async()=>{throw Error(credentials.ozonKey);}),error=>!error.message.includes(credentials.ozonKey));assert.equal(redact('Client 12345 '+credentials.ozonKey,credentials),'Client 12345 [скрыто]');});
test('WB update retains all size IDs and existing characteristics',()=>{const original={nmID:12,vendorCode:'AW',brand:'B',title:'Watch',description:'Description',sizes:[{chrtID:34,techSize:'0',skus:['123'],readonly:'ignore'}],characteristics:[{id:1,value:['white']}],dimensions:{length:10,width:10,height:5,weightBrutto:.1},kizMarked:false,photos:[{big:'url'}]};const body=wbUpdateDraft(original);assert.deepEqual(body[0].characteristics,original.characteristics);assert.equal(body[0].sizes[0].chrtID,34);assert.equal(body[0].sizes[0].readonly,undefined);assert.equal(body[0].photos,undefined);assert.deepEqual(validateListing('wb','update',body),[]);body[0].sizes[0].skus.push('another');assert.equal(original.sizes[0].skus.length,1);assert.throws(()=>wbUpdateDraft({...original,sizes:[{skus:['123']}]}));});
test('Ozon update merges full details and keeps images and mandatory dimensions',()=>{const body=ozonUpdateDraft({offer_id:'AW',name:'Watch',price:'370',vat:'0',primary_image:['https://example.com/main.jpg'],images:['https://example.com/other.jpg']},{description_category_id:1,type_id:2,height:50,width:100,depth:100,dimension_unit:'mm',weight:100,weight_unit:'g',attributes:[{id:10,values:[{value:'white',dictionary_value_id:123}]}]});assert.equal(body.items[0].attributes[0].values[0].dictionary_value_id,123);assert.equal(body.items[0].images.length,2);assert.deepEqual(validateListing('ozon','update',body),[]);});
test('new drafts require category, barcode, dimensions and do not accidentally send multi-item requests',()=>{const p={sku:'AW',name:'Watch',marketplaces:{ozon:{price:370}}};const wb=blankListing('wb',p),ozon=blankListing('ozon',p);assert.ok(validateListing('wb','create',wb).length);assert.ok(validateListing('ozon','create',ozon).length);assert.ok(validateListing('wb','create',[...wb,...wb]).length);assert.ok(validateListing('ozon','create',{items:[...ozon.items,...ozon.items]}).length);assert.equal(listBody('wb','AW').settings.filter.textSearch,'AW');assert.equal(listBody('ozon','AW').filter.offer_id[0],'AW');});
test('product templates cannot copy marketplace draft IDs to another product',async()=>{const {blankProduct,createTemplate,applyTemplate}=await import('../calc.js');const p=blankProduct();p.listingDrafts={wb:{mode:'update',body:'[{"nmID":12}]'}};const t=createTemplate(p,'No IDs');assert.equal(t.inputs.listingDrafts,undefined);const q=blankProduct();q.listingDrafts={ozon:{mode:'create',body:'{}'}};assert.deepEqual(applyTemplate(q,t).listingDrafts,q.listingDrafts);});
test('credentials remain outside product and exportable drafts even when saved locally',async()=>{const {JSDOM}=await import('jsdom'),dom=new JSDOM('<div id="api"></div>',{url:'https://tpskym.github.io/wb-cost-pwa/'});globalThis.localStorage=dom.window.localStorage;const {mountMarketplaceUI}=await import('../marketplace-ui.js');const container=dom.window.document.querySelector('#api'),product={id:'private-product',name:'Watch',sku:'AW'};mountMarketplaceUI({container,product,settingsOnly:true,save:()=>{},toast:()=>{}});const node=s=>container.querySelector(s);node('#wb-api-token').value='local-wb-secret';node('#ozon-api-key').value='local-ozon-secret';node('#ozon-client').value='12345';node('#remember-api-keys').checked=true;node('#api-save-keys').onclick();const serialized=JSON.stringify(product);assert.ok(!serialized.includes('local-wb-secret'));assert.ok(!serialized.includes('local-ozon-secret'));assert.ok(localStorage.getItem('workshop-marketplace-keys-v1'));node('#api-forget-keys').onclick();assert.equal(localStorage.getItem('workshop-marketplace-keys-v1'),null);});
test('WB file upload sends multipart file with product/position headers directly and no JSON content type',async()=>{const {uploadWBPhoto}=await import('../marketplace-api.js');let call;await uploadWBPhoto(credentials,12,4,new File(['photo'],'photo.png',{type:'image/png'}),async(url,options)=>{call={url,options};return new Response('{}');});assert.equal(call.url,'https://content-api.wildberries.ru/content/v3/media/file');assert.equal(call.options.headers['X-Nm-Id'],'12');assert.equal(call.options.headers['X-Photo-Number'],'4');assert.equal(call.options.headers['Content-Type'],undefined);assert.ok(call.options.body instanceof FormData);assert.equal(call.options.body.get('uploadfile').name,'photo.png');await assert.rejects(()=>uploadWBPhoto(credentials,12,4,new File(['photo'],'p.png'),async()=>{throw Error('network');}),error=>error.uncertain===true);});
test('Ozon key roles use the read-only roles endpoint and are described without guessing grants',async()=>{const {describeOzonRoles}=await import('../marketplace-api.js');let url;const result=await marketRequest('ozon','roles',credentials,{},async target=>{url=target;return new Response(JSON.stringify({roles:[{name:'Product',methods:[{path:'/v3/product/import'}]},{name:'Catalog',methods:['/v1/description-category/tree']}]}));});assert.equal(url,'https://api-seller.ozon.ru/v1/roles');const text=describeOzonRoles(result);assert.ok(text.includes('Product'));assert.ok(text.includes('/v1/description-category/tree'));assert.ok(describeOzonRoles({}).includes('не вернул'));});
test('Ozon permission failures identify the required role for each supported operation',async()=>{for(const operation of ['categories','attributes','values','searchValues','list','info','details','create','update','status']){const role=['categories','attributes','values','searchValues'].includes(operation)?'Description Category':'Product';await assert.rejects(()=>marketRequest('ozon',operation,credentials,{},async()=>new Response(JSON.stringify({message:'Api-Key is missing a required role for a method'}),{status:403})),error=>error.message.includes('Не хватает доступа к методу /')&&error.message.includes('«'+role+'»')&&error.message.includes('Применить ключи')&&!error.message.includes(credentials.ozonKey));}});
test('generic Ozon 403 does not claim a confirmed missing role',async()=>{await assert.rejects(()=>marketRequest('ozon','categories',credentials,{},async()=>new Response('Forbidden',{status:403})),error=>error.message.includes('Description Category')&&error.message.includes('Проверьте доступ')&&!error.message.includes('Не хватает'));});
test('Ozon access summary confirms complete roles and never confirms unknown or read-only grants',async()=>{const {ozonAccessSummary}=await import('../marketplace-api.js');assert.match(ozonAccessSummary({roles:[{name:'Product'},{name:'Description Category'},{name:'Stocks'},{name:'Rating'},{name:'Barcode'}]}),/Прав Ozon достаточно/);assert.match(ozonAccessSummary({roles:[{name:'Product'}]}),/не подтверждены.*Description Category/);assert.doesNotMatch(ozonAccessSummary({roles:[{name:'Product read-only'},{name:'Description Category'}]}),/^Прав Ozon достаточно/);assert.match(ozonAccessSummary({}),/Не удалось определить/);});
test('Ozon category and type use characteristic details when summary contains empty IDs',()=>{const body=ozonUpdateDraft({offer_id:'stand',description_category_id:0,type_id:null},{offer_id:'stand',description_category_id:123,type_id:456,attributes:[]});assert.equal(body.items[0].type_id,456);assert.equal(body.items[0].description_category_id,123);});
test('Ozon role summary includes Barcode and barcode generation failures name the role',async()=>{const {ozonAccessSummary}=await import('../marketplace-api.js');assert.match(ozonAccessSummary({roles:[{name:'Product'},{name:'Description Category'},{name:'Stocks'},{name:'Rating'}]}),/не подтверждены права Ozon: Barcode/);await assert.rejects(()=>marketRequest('ozon','barcodes',credentials,{product_ids:[42]},async()=>new Response(JSON.stringify({message:'Api-Key is missing a required role for a method'}),{status:403})),/Нужная роль Ozon: «Barcode»/);});
test('FBO permission hint points to reports and checks the exact method instead of an invented Analytics role',async()=>{const {ozonPermissionHint,ozonAccessSummary}=await import('../marketplace-api.js');const hint=ozonPermissionHint('warehouseFbo',true);assert.match(hint,/«Report»/);assert.match(hint,/\/v1\/analytics\/stocks/);assert.doesNotMatch(hint,/Нужная роль Ozon: «Analytics»/);assert.doesNotMatch(ozonAccessSummary({roles:[{name:'Product'}]}),/Analytics/);});

test('WB document exemption uses fresh listing, protects documents and verifies result',async()=>{
 const {confirmWBNoDocuments}=await import('../marketplace-api.js');
 const card={nmID:77,vendorCode:'SKU',title:'Fresh',dimensions:{length:2},characteristics:[{id:1,value:['A']}],sizes:[{chrtID:5,skus:['123']}],gtin:'123',kizMarked:false,photos:[{big:'url'}]};
 const writes=[];
 let live=card;
 const request=async(op,body)=>{
  if(op==='list')return {cards:[live]};
  assert.equal(op,'update');writes.push(body);live={...card,documents:{excludeDocuments:true}};return {};
 };
 const run=()=>confirmWBNoDocuments(request,{...card,title:'Old'},()=>{},async()=>{});
 live={...card,nmID:78};await assert.rejects(run(),/ID WB/);
 live={...card,documents:{items:[{id:5}]}};await assert.rejects(run(),/документы/);
 live=card;assert.equal((await run()).documents.excludeDocuments,true);await run();
 const {photos,...expected}=card;
 assert.deepEqual(writes,[[{...expected,documents:{excludeDocuments:true}}]]);
});
test('Ozon updates preserve swatch and only omit cover when selected',async()=>{
 const {prepareOzonUpdate}=await import('../marketplace-api.js');
 const draft={items:[{color_image:['https://example.com/sw.jpg'],images:['a','b','c']}]};
 assert.deepEqual(prepareOzonUpdate(draft).items[0],{color_image:'https://example.com/sw.jpg',images:['a','b','c']});
 assert.deepEqual(prepareOzonUpdate(draft,true).items[0].images,['b','c']);
 assert.equal(draft.items[0].images.length,3);
 assert.throws(()=>prepareOzonUpdate({items:[{images:['a']}]},true));
 assert.deepEqual(prepareOzonUpdate({items:[{color_image:[]}]}).items,[{}]);
});
test('Ozon update keeps flat video links, titles, covers and separate repeating groups',()=>{
 const attr=(complex_id,id,value)=>({complex_id,id,values:[{value}]});
 const fields=[attr(1,2,'first'),attr(2,3,'cover'),attr(1,1,'link'),attr(1,2,'second'),attr(1,1,'other')];
 const normalize=complex_attributes=>ozonUpdateDraft({offer_id:'demo'},{complex_attributes}).items[0].complex_attributes;
 const groups=normalize(fields);
 assert.deepEqual(groups.map(g=>g.attributes),[[fields[0],fields[2]],[fields[1]],[fields[3],fields[4]]]);
 assert.deepEqual(normalize(groups),groups);
});
test('WB MP4 batch requires exact unique articles, confirms replacements and rechecks IDs',async()=>{
 const {publishWBVideo}=await import('../marketplace-api.js');
 const cards=[{vendorCode:'test-a',nmID:1,video:'existing'},{vendorCode:'test-b',nmID:2}];
 const file=new File(['0000ftypisom0000'],'demo.mp4',{type:'video/mp4'});
 const sent=[];
 const options={file,articles:'test-b\ntest-a',request:async()=>({cards}),upload:async(id,video)=>sent.push([id,video]),confirm:async text=>{assert.match(text,/test-a · WB 1 · замена/);return true;},progress(){},active(){},pause:async()=>{}};
 await assert.rejects(publishWBVideo({...options,articles:'test-a\nTEST-A'}),/повторов/);
 await assert.rejects(publishWBVideo({...options,articles:'test'}),/точный/);
 await assert.rejects(publishWBVideo({...options,file:new File(['test'],'test.mp4')}),/MP4/);
 await publishWBVideo({...options,confirm:async()=>false});
 let count=0;
 await assert.rejects(publishWBVideo({...options,request:async()=>({cards:count++?[{vendorCode:'test-b',nmID:7}]:cards})}),/изменилась/);
 assert.equal(sent.length,0);
 await publishWBVideo(options);
 assert.deepEqual(sent,[[2,file],[1,file]]);
});
test('WB allows only an unambiguous missing document verdict with no attachments',async()=>{
 const {confirmWBNoDocuments}=await import('../marketplace-api.js');
 const card={nmID:77,vendorCode:'sample',title:'Sample',dimensions:{length:2},characteristics:[],sizes:[{chrtID:5,skus:['123']}]};
 const verdict={isFullyChecked:true,status:2,reason:'documents_missing'};
 const docs={overallVerdict:verdict,excludeDocuments:false,issues:[{code:'document_missing',documentTypes:[1]}]};
 let writes=0,live;
 const request=async(op,body)=>{
  if(op==='list')return {cards:[{...card,documents:live}]};
  writes++;assert.deepEqual(body[0].documents,{excludeDocuments:true});
  live={excludeDocuments:true};return {};
 };
 const run=()=>confirmWBNoDocuments(request,card,()=>{},async()=>{});
 for(const change of [{items:[{}]},{files:[]},{overallVerdict:{...verdict,isFullyChecked:false}},{issues:[...docs.issues,{code:'unknown'}]},{issues:[]},{issues:[{...docs.issues[0],file:'extra'}]}]){
  live={...docs,...change};await assert.rejects(run(),/документы/);
 }
 assert.equal(writes,0);live=docs;assert.equal((await run()).documents.excludeDocuments,true);assert.equal(writes,1);
});
