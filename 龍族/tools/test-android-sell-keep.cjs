// 1.1.18：安卓「自動販售」單件介面補「保留不賣」（node tools/test-android-sell-keep.cjs）
const fs=require('fs'),assert=require('node:assert/strict');
const ver=JSON.parse(fs.readFileSync(__dirname+'/../android/content/manifest.json')).version;
const src=fs.readFileSync(__dirname+`/../android/content/${ver}/ui/mobile.js`,'utf8');
const body=src.slice(src.indexOf('function sellForm('));const fn=body.slice(0,body.indexOf('\n',body.indexOf('移除此物品規則')));
let saved=[],cfg={enabled:true,freeSlots:10,rules:[{kind:'item',no:5,name:'舊',}]};
const nodes=[];const mk=(tag,text)=>{const n={tag,text,children:[],append(...c){this.children.push(...c)},checked:false,value:''};nodes.push(n);return n;};
const env={page:{replaceChildren(){}},section:t=>mk('section',t),settings:()=>({sell:cfg}),check:(b,t,v)=>{const n=mk('input',t);n.checked=!!v;return n},number:(b,t,v)=>{const n=mk('input',t);n.value=v;return n},
 el:(t,x)=>mk(t,x),button:(t,f)=>{const n=mk('button',t);n.fn=f;return n},save:p=>{saved.push(p);return Promise.resolve();},message:()=>{}};
const sellForm=new Function(...Object.keys(env),fn+';return sellForm;')(...Object.values(env));
const btn=t=>nodes.filter(n=>n.tag==='button'&&n.text===t).at(-1);
sellForm({no:9,name:'短劍'});
assert.ok(nodes.some(n=>n.text==='目前：沒有規則'));assert.ok(!btn('移除此物品規則'));
btn('保留不賣').fn();
assert.deepEqual(saved[0].sell.rules,[{kind:'item',no:5,name:'舊'},{kind:'item',no:9,name:'短劍',keep:true}]);
assert.equal(saved[0].sellRules.length,2,'有販售規則時整份送');
cfg={rules:[{kind:'item',no:9,name:'短劍',keep:true}]};saved=[];
sellForm({no:9,name:'短劍'});assert.ok(nodes.some(n=>n.text==='目前：保留不賣'));
btn('移除此物品規則').fn();assert.deepEqual(saved[0].sell.rules,[]);
cfg={rules:[]};saved=[];sellForm({no:9,name:'短劍'});btn('保留不賣').fn();
assert.deepEqual(saved[0].sellRules,[],'只有保留規則時不觸發回城販售');
btn('加入販售').fn();assert.deepEqual(saved[1].sellRules,[],'沒勾「開啟自動販售」就不能賣（1.1.25）');assert.equal(saved[1].sell.rules.length,1);
cfg={enabled:true,rules:[]};saved=[];sellForm({no:9,name:'短劍'});btn('加入販售').fn();assert.deepEqual(saved[0].sellRules,[{kind:'item',no:9,name:'短劍'}]);
console.log('ALL PASS test-android-sell-keep');
