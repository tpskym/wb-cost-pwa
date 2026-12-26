import test from 'node:test'
import assert from 'node:assert/strict'
import {pbkdf2Sync,createDecipheriv} from 'node:crypto'
import {makeInvitation,mobileProject} from '../phone-setup.js'
const firebase={project_info:{project_id:'demo-test',project_number:'123456'},client:[{
 client_info:{mobilesdk_app_id:'1:123456:android:abc',android_client_info:{package_name:'ru.tpskym.workshop'}},
 api_key:[{current_key:'demo-client'}],other:'excluded'
}]}
const keys={wbToken:'demo-WB',ozonClient:'42',ozonKey:'demo-Ozon',yandexDiskToken:'excluded'}
function open({code,file}){
 const decode=k=>Buffer.from(file[k],'base64')
 const box=decode('box')
 const c=createDecipheriv('aes-256-gcm',pbkdf2Sync(code,decode('salt'),600000,32,'sha256'),decode('iv'))
 c.setAAD(Buffer.from(file.type))
 c.setAuthTag(box.subarray(-16))
 return JSON.parse(Buffer.concat([c.update(box.subarray(0,-16)),c.final()]))
}
test('Два независимых телефона, шифрование, только доступы для Android',async()=>{
 const a=await makeInvitation(keys,{id:'ad',secret:'demo-secret'},firebase)
 const b=await makeInvitation(keys,{},firebase)
 assert.match(a.code,/^\d{20}$/)
 assert.notEqual(a.code,b.code)
 assert.notEqual(a.file.salt,b.file.salt)
 assert.ok(!JSON.stringify(a.file).includes('demo-'))
 assert.throws(()=>open({...a,code:b.code}))
 assert.throws(()=>open({...a,file:{...a.file,type:'workshop-reply-v1'}}))
 const info=open(a)
 assert.ok(!JSON.stringify(info).includes('excluded'))
 assert.equal(info.credentials.ozonPerformance.secret,'demo-secret')
 assert.equal(info.credentials.wbToken,keys.wbToken)
 assert.equal(info.credentials.ozonKey,keys.ozonKey)
 assert.equal(info.firebase.project_info.project_id,'demo-test')
 assert.ok(!open(b).credentials.ozonPerformance)
})
test('Отклоняет сервисный ключ, другой пакет и неполные доступы',async()=>{
 assert.throws(()=>mobileProject({...firebase,private_key:'fake'}))
 assert.throws(()=>mobileProject({...firebase,client:[]}))
 await assert.rejects(makeInvitation({},null,firebase))
 await assert.rejects(makeInvitation({...keys,ozonKey:''},null,firebase))
})
