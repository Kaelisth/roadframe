import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {DEPARTURES}=await load('core/cities')
const {Passport,bookKey,rewards,totalStamps,goals}=await load('game/passport')
const {finishes}=await load('vehicle/coupe')
function memory() {
  const map=new Map()
  return { getItem:id=>map.get(id), setItem:(id,v)=>map.set(id,v) }
}

test('each real place has three stamps and an offline postcard. Custom, mock and world shifts never grant travel',()=>{
  const store=memory(),p=new Passport(store)
  assert.equal(totalStamps,45)
  p.travel('tokyo','live',2000,.1)
  p.travel('tokyo','live',2,40)
  p.travel('tokyo','archive',1,0)
  for(const invalid of [Infinity,NaN,-1,0]) p.travel('tokyo','archive',invalid,.05)
  p.travel('tokyo','mock',1,.05)
  p.mark('tokyo','photo','mock')
  p.mark('tokyo','trip',undefined)
  p.travel('custom','live',1,.05)
  p.mark('custom','trip','live')
  p.flush()
  assert.equal(store.getItem(bookKey),undefined)
  assert.equal(p.distance,0)
  assert.equal(p.count,0)
  assert.equal(p.page('custom'),undefined)
  for(const {id} of DEPARTURES) {
    assert.ok(readFileSync(`src/data/postcards/${id}.jpg`).length>9000)
    for(let i=0;i<goals[id]+11;i++) p.travel(id,i<8?'archive':'live',1,.05)
    assert.equal(p.takeAward().kind,'road')
    p.mark(id,'trip','archive')
    p.mark(id,'trip','live')
    p.mark(id,'photo','archive')
    p.mark(id,'photo','live')
  }
  assert.equal(p.count,totalStamps)
  assert.equal(new Passport(store).distance,p.distance)
  const data=JSON.parse(store.getItem(bookKey))
  assert.deepEqual(Object.keys(data),DEPARTURES.map(d=>d.id))
  for(const item of Object.values(data)) assert.deepEqual(Object.keys(item),['metres','photo','trip'])
})

test('unlock notices fire only once, survive refresh and do not change the original five paints',()=>{
  const store=memory(),p=new Passport(store)
  assert.deepEqual(Object.keys(finishes).filter(key=>p.canUse(key)),['ember','alpine','riviera','garnet','graphite'])
  for(const key of [...Object.keys(rewards),'flare','cobalt','aurora'])assert.ok(!p.canUse(key))
  let i=0
  for(const {id} of DEPARTURES) for(const kind of ['photo','trip']) {
    p.mark(id,kind,'live')
    const notice=p.takeAward()
    assert.equal(p.count,++i)
    assert.equal(notice.finish,Object.keys(rewards).find(k=>rewards[k]===i))
    if (notice.finish) assert.ok(p.canUse(notice.finish))
    assert.equal(p.takeAward(),undefined)
    const other=new Passport(store)
    assert.equal(other.count,i)
    assert.equal(other.takeAward(),undefined)
    for(const [key,n] of Object.entries(rewards)) assert.equal(other.canUse(key),i>=n)
  }
})

test('progress merges across two tabs. Blocked, corrupt or implausible storage cannot inject extra places or awards',()=>{
  const store=memory()
  store.setItem(bookKey,'{bad json')
  assert.equal(new Passport(store).count,0)
  store.setItem(bookKey,JSON.stringify({tokyo:{photo:'true',metres:-2,trip:1},ghost:{metres:99999,trip:true}}))
  const a=new Passport(store),b=new Passport(store)
  assert.equal(a.count,0)
  a.mark('tokyo','photo','archive')
  a.travel('tokyo','live',1.2,.05)
  b.travel('tokyo','live',.4,.05)
  b.mark('tokyo','trip','archive')
  a.flush()
  assert.equal(a.distance,1.6)
  assert.equal(a.count,2)
  assert.equal(new Passport(store).count,2)
  assert.ok(!store.getItem(bookKey).includes('ghost'))
  const blocked=new Passport({getItem(){throw Error()},setItem(){throw Error()}})
  blocked.mark('paris','trip','live')
  blocked.mark('paris','photo','live')
  blocked.flush()
  assert.equal(blocked.count,2)
})
