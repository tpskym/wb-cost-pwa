import {createHash,sign,randomBytes,createCipheriv} from 'node:crypto'
import {zipSync} from 'fflate'
const project='masterskaya-513511'
const prefix='projects/'+project+'/databases/(default)/documents'
const api='https://firestore.googleapis.com/v1/'+prefix
const digest=s=>createHash('sha256').update(s).digest()
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
function fail(status){throw Object.assign(Error('sync'),{status})}
async function request(fetcher,url,init={}){
 const res=await fetcher(url,{...init,signal:AbortSignal.timeout(12000),redirect:'error',credentials:'omit'})
 if(!res.ok)fail(res.status)
 return res.json()
}
export function liveDocument(keys,snapshot){
 const fields=['wbToken','ozonClient','ozonKey'].map(k=>String(keys[k]||'').trim())
 if(!fields[0]&&!(fields[1]&&fields[2]))fail(400)
 const secret=digest('workshop:live:v1\n'+fields.join('\n')).toString('hex')
 const id=digest('read:'+secret).toString('hex')
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',digest('box:'+secret),iv)
 cipher.setAAD(Buffer.from(id))
 const data=Buffer.from(JSON.stringify(snapshot))
 if(data.length>12582912)fail(413)
 const zip=zipSync({data},{level:6})
 const box=Buffer.concat([iv,cipher.update(zip),cipher.final(),cipher.getAuthTag()]).toString('base64')
 if(box.length>990000)fail(413)
 return {id,box}
}
export async function publishLive(keys,snapshot,service,fetcher=fetch){
 if(service?.project_id!==project||!snapshot?.parts||!Object.keys(snapshot.parts).length)fail(400)
 const {id,box}=liveDocument(keys,snapshot)
 const url='https://oauth2.googleapis.com/token',iat=Math.floor(Date.now()/1000)
 const jwt=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:service.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:url,iat,exp:iat+3600})
 const assertion=jwt+'.'+sign('RSA-SHA256',Buffer.from(jwt),service.private_key).toString('base64url')
 const auth=await request(fetcher,url,{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})})
 if(!auth.access_token)fail(401)
 const name=prefix+'/live/'+id
 const fields={box:{stringValue:box},expires:{timestampValue:new Date(Date.now()+7*86400000).toISOString()}}
 const result=await request(fetcher,api+':commit',{method:'POST',
  headers:{Authorization:'Bearer '+auth.access_token,'Content-Type':'application/json'},
  body:JSON.stringify({writes:[{update:{name,fields}}]})})
 if(!result.writeResults?.length)fail(502)
 const read=await request(fetcher,api+'/live/'+id)
 if(read?.fields?.box?.stringValue!==box)fail(502)
 return {bytes:box.length}
}
