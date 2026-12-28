module.exports=({test,assert,day,row,base,open,liveFixture,preparedFixture})=>{
  async function checkArchive(mode){
    const {bridge,response,id,at}=liveFixture()
    const old=day(-12),month=old.slice(0,7)
    const db=base(),fbs=db.orderSnapshots[0]
    for(const snapshot of db.orderSnapshots)snapshot.updatedAt=new Date(at-60000).toISOString()
    const pending=n=>({...row('wb-fbs',n,-12),id:'wb-fbs:'+n,status:'В доставке',rawStatus:'complete / waiting'})
    fbs.wbOrderIdsRefreshed=true
    fbs.rows=[pending(125),pending(126),{...pending(127),rawStatus:'complete / sold'},
      {...pending(128),orderedAt:day(-90)+'T00:00:00+03:00'}]
    const entry=n=>({order:{id:n,createdAt:old+'T00:00:00+03:00'},state:{id:n,wbStatus:'sold',supplierStatus:'complete'}})
    const doc={from:old,to:old,rows:[entry(125),entry(126)]}
    if(mode==='partial')doc.rows[1].state.id=1000
    if(mode==='date')doc.rows[1].order.createdAt=day(-13)+'T00:00:00+03:00'
    if(mode==='newer')fbs.rows[1].wbStatusAt=at+500
    const reply=preparedFixture(bridge,{['orders-wbOrders-'+month]:doc},mode==='stale'?at-40*3600000:at)
    const a=open(db,(url,body,method)=>{
      assert.equal(method,'GET')
      assert.equal(url.hostname,'firestore.googleapis.com')
      if(url.pathname.endsWith(id))return response
      if(mode==='account')a.w.Android.liveKey=()=>''
      return mode==='missing'?null:reply(url,body,method)
    },bridge)
    try{
      const d=a.w.document
      d.querySelector('#orders-source').value='wb-fbs'
      await d.querySelector('#orders-refresh').onclick()
      const orders=a.db.orderSnapshots.find(s=>s.source==='wb-fbs').rows
      const status=n=>orders.find(r=>r.orderId===String(n)).rawStatus
      const archived=mode!=='missing'&&mode!=='account'&&mode!=='stale'
      assert.equal(status(125),archived?'complete / sold':'complete / waiting',mode)
      assert.equal(status(126),mode==='success'?'complete / sold':'complete / waiting',mode)
      assert.equal(status(127),'complete / sold')
      assert.equal(status(128),'complete / waiting')
      if(mode!=='account')assert.equal(status(39),'new / waiting')
      assert.equal(a.requests.length,2,mode)
      assert.equal(new Set(a.requests).size,2)
      assert.deepEqual(a.errors,[])
      const note=d.querySelector('#orders-progress').textContent
      if(mode==='success')assert.doesNotMatch(note,/не удалось сверить|архив недоступен|нет статуса в архиве/)
      else if(mode!=='account')assert.match(note,/архив недоступен|нет статуса в архиве/)
    }finally{a.w.close()}
  }
  test('WB FBS · сверка старых статусов, один GET за месяц, нет подмены свежего статуса',async()=>{
    for(const mode of ['success','partial','date','newer'])await checkArchive(mode)
  })
  test('WB FBS · архив недоступен, устарел или кабинет сменился',async()=>{
    for(const mode of ['missing','stale','account'])await checkArchive(mode)
  })
}
