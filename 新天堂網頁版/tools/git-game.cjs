// 讓 build-data.cjs 直接讀 git 裡的舊版遊戲，不用解壓縮到硬碟，也不會動到作者來源的檔案。
// 用法：WIKI_GIT=<遊戲 repo> WIKI_COMMIT=<提交> node -r ./tools/git-game.cjs tools/build-data.cjs <repo>/天堂網頁版
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const repo=process.env.WIKI_GIT,commit=process.env.WIKI_COMMIT;
if(repo&&commit){
  const root=path.resolve(repo,'天堂網頁版');
  const tar=execFileSync('git',['archive','--format=tar',commit+':天堂網頁版','index.html','data'],{cwd:repo,maxBuffer:1<<30});
  const files=new Map(),text=(at,n)=>{const s=tar.toString('utf8',at,at+n),z=s.indexOf('\0');return z<0?s:s.slice(0,z);};
  let long='';
  for(let p=0;p+512<=tar.length&&tar[p];){
    const size=parseInt(text(p+124,12),8)||0,type=String.fromCharCode(tar[p+156]),prefix=text(p+345,155);
    const body=tar.subarray(p+512,p+512+size),name=long||(prefix?prefix+'/':'')+text(p,100);long='';
    if(type==='x')long=/ path=([^\n]+)/.exec(body.toString('utf8'))?.[1]||'';
    else if(type==='0'||type==='\0')files.set(path.join(root,name).toLowerCase(),body);
    p+=512+Math.ceil(size/512)*512;
  }
  const inside=file=>typeof file==='string'&&path.resolve(file).toLowerCase().startsWith(root.toLowerCase()+path.sep);
  const read=fs.readFileSync,exists=fs.existsSync;
  fs.readFileSync=(file,options)=>{
    if(!inside(file))return read(file,options);
    const body=files.get(path.resolve(file).toLowerCase());
    if(!body)throw Object.assign(new Error('ENOENT（'+commit+'）：'+file),{code:'ENOENT'});
    const encoding=typeof options==='string'?options:options?.encoding;
    return encoding?body.toString(encoding):Buffer.from(body);
  };
  fs.existsSync=file=>inside(file)?files.has(path.resolve(file).toLowerCase()):exists(file);
}
