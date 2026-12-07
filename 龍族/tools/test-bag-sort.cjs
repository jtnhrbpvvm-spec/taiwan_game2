const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const file=process.env.RAJA_SORT_SOURCE||path.resolve(__dirname,'../content/'+JSON.parse(fs.readFileSync(path.resolve(__dirname,'../content/manifest.json'))).version+'/game-hook.js');
const source=fs.readFileSync(file,'utf8'),a=source.indexOf('  function bagSortMake('),b=source.indexOf('  const bagSort = bagSortMake(',a);assert(a>=0&&b>a);
const make=vm.runInNewContext(source.slice(a,b)+';bagSortMake');
function fixture(){let time=1000,locked=false,calls=0,releases=0,fail=false,hold=null;const logs=[];
 const s={key:'warrior',ready:true,safe:true,bag:[[1001,5],[6323,100,100,0,0,545,101,0,0,0],[]]};
 const sorter=make({snapshot:()=>s,now:()=>time,acquire:()=>{if(locked)return false;locked=true;return true},release:()=>{locked=false;releases++},log:m=>logs.push(m),request:async()=>{calls++;if(fail)throw Error('BUSY');if(hold)await hold;}});
 return {s,sorter,logs,advance:n=>time+=n,lock:x=>locked=x,fail:x=>fail=x,hold:p=>hold=p,calls:()=>calls,releases:()=>releases};}
(async()=>{
 let f=fixture();await f.sorter.tick();assert.equal(f.calls(),0);assert.equal(f.sorter.status().nextAt,601000);
 f.advance(599000);f.s.bag[0][1]++;await f.sorter.tick();assert.equal(f.calls(),0,'inventory changes must not sort early');f.advance(1000);await f.sorter.tick();assert.equal(f.calls(),1);
 f.s.bag.reverse();f.advance(599000);await f.sorter.tick();assert.equal(f.calls(),1);f.advance(1000);await f.sorter.tick();assert.equal(f.calls(),2);console.log('PASS exactly ten-minute intervals; loot and reorder do not trigger early sorting');
 f=fixture();await f.sorter.tick();f.s.safe=false;f.advance(600000);await f.sorter.tick();assert.equal(f.calls(),0);f.advance(5000);f.s.safe=true;await f.sorter.tick();assert.equal(f.calls(),1);assert.equal(f.releases(),1);f.advance(599999);await f.sorter.tick();assert.equal(f.calls(),1);f.advance(1);await f.sorter.tick();assert.equal(f.calls(),2);console.log('PASS busy work deferred; interval starts again after completion');
 f=fixture();let finish;f.hold(new Promise(r=>finish=r));await f.sorter.tick();f.advance(600000);const task=f.sorter.tick();await Promise.resolve();f.advance(600000);await f.sorter.tick();assert.equal(f.calls(),1,'only one sorting request in flight');finish();await task;f.hold(null);f.advance(599999);await f.sorter.tick();assert.equal(f.calls(),1);f.advance(1);await f.sorter.tick();assert.equal(f.calls(),2);console.log('PASS no overlapping sort or catch-up burst');
 f=fixture();f.fail(true);await f.sorter.tick();f.advance(600000);await f.sorter.tick();assert.equal(f.calls(),1);assert.equal(f.logs.length,1);assert.equal(f.releases(),1);f.advance(30000);await f.sorter.tick();assert.equal(f.calls(),1,'failure must not create a faster retry cycle');f.fail(false);f.advance(570000);await f.sorter.tick();assert.equal(f.calls(),2);console.log('PASS failed sort waits ten minutes and releases the lock');
 f=fixture();await f.sorter.tick();f.advance(590000);f.s.ready=false;await f.sorter.tick();assert.equal(f.sorter.status().nextAt,null);f.s.ready=true;await f.sorter.tick();f.advance(10000);await f.sorter.tick();assert.equal(f.calls(),0);f.advance(590000);await f.sorter.tick();assert.equal(f.calls(),1);f.s.key='priest';await f.sorter.tick();f.advance(599999);await f.sorter.tick();assert.equal(f.calls(),1);f.advance(1);await f.sorter.tick();assert.equal(f.calls(),2);console.log('PASS offline/scene readiness and separate character timers');
 f=fixture();f.s.bag=[[],[]];await f.sorter.tick();f.advance(600000);await f.sorter.tick();assert.equal(f.calls(),0);console.log('PASS empty inventory does not send a pointless sort');
 console.log('ALL PASS');
})().catch(e=>{console.error(e);process.exitCode=1});
