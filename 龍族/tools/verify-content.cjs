const fs=require('node:fs'),crypto=require('node:crypto'),cp=require('node:child_process'),assert=require('node:assert/strict');
let count=0;
for(const base of ['content','android/content']){
 const m=JSON.parse(fs.readFileSync(base+'/manifest.json'));
 for(const row of m.files){const path=`${base}/${m.version}/${row.path}`,b=fs.readFileSync(path);
  assert.equal(b.length,row.size,path+' size');assert.equal(crypto.createHash('sha256').update(b).digest('hex'),row.sha256,path+' sha256');
  if(path.endsWith('.js')){cp.execFileSync(process.execPath,['--check',path],{stdio:'pipe'});count++;}
 }
 console.log(`PASS ${base}/${m.version}: ${m.files.length} file sizes/hashes`);
}
console.log(`PASS syntax: ${count} JavaScript files`);
