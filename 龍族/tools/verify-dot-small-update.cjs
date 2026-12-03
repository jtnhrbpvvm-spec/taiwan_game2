// 比對使用者指定 APK 與發佈小檔；不開程式、不連網、不讀登入資料。
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const yauzl=require(require.resolve('yauzl',{paths:['C:/Users/a2095/Desktop/龍族桌寵']}));
const root=path.resolve(__dirname,'..');
const apk=process.argv[2]||'C:/Users/a2095/android-dev/raja-pet-debug-content64-20261203/app/build/outputs/apk/debug/app-debug.apk';
const m=JSON.parse(fs.readFileSync(path.join(root,'android/content/manifest.json'),'utf8'));
function entries(file,names){return new Promise((resolve,reject)=>{
  yauzl.open(file,{lazyEntries:true},(err,zip)=>{
    if(err)return reject(err);const found=new Map();zip.on('error',reject);zip.on('end',()=>resolve(found));
    zip.on('entry',e=>{if(!names.has(e.fileName)){zip.readEntry();return;}
      zip.openReadStream(e,(err,s)=>{if(err)return reject(err);const chunks=[];s.on('data',b=>chunks.push(b));s.on('error',reject);s.on('end',()=>{found.set(e.fileName,Buffer.concat(chunks));zip.readEntry();});});
    });zip.readEntry();
  });
});}
(async()=>{
  const assets=await entries(apk,new Set(m.files.map(f=>'assets/'+f.path)));
  for(const f of m.files){const b=fs.readFileSync(path.join(root,'android/content',m.version,f.path));assert(b.equals(assets.get('assets/'+f.path)),f.path+' differs from tested APK');assert.equal(b.length,f.size);assert.equal(crypto.createHash('sha256').update(b).digest('hex'),f.sha256);}
  const old=await entries(path.join(root,'raja-pet-1.0.56.apk'),new Set(['classes.dex']));
  assert(old.get('classes.dex')?.includes(Buffer.from('__RAJA_FUNCTION__')),'existing APK must support finder wrap');
  assert.equal(m.shell,1);
  console.log('PASS: '+m.files.length+' content files identical to DOT APK; hashes and existing APK finder-wrap support verified');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
