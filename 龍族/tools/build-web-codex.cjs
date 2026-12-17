// 以最新版內容產生單檔網頁小百科，不讀桌面過時原始碼、不連線網路。
const fs=require('node:fs'),path=require('node:path');
const project=path.resolve(__dirname,'..');
const source=process.env.RAJA_CODEX_SOURCE||path.join(project,'content',JSON.parse(fs.readFileSync(path.join(project,'content/manifest.json'))).version);
const output=process.argv[2]||path.join(project,'龍族網頁版小百科.html');
const read=f=>fs.readFileSync(path.join(source,f),'utf8');
const inline=code=>'<script>\n'+code.replace(/<\/script/gi,'<\\/script')+'\n</script>';
let html=read('ui/codex.html');
html=html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*\/>/,'<meta name="viewport" content="width=device-width,initial-scale=1" />\n<meta name="description" content="龍族裝備小百科，依職業查看一般與特殊技能裝備、坐騎鞍、效果和取得方式。" />');
html=html.replace('<title>小百科</title>','<title>龍族網頁版小百科</title>').replace('小百科・裝備 <small','龍族網頁版小百科・裝備 <small');
for(const file of ['../codex-data.js','../stat-alloc.js','codex-special.js','codex-mount.js','codex.js','feature-help.js']){
 const tag='<script src="'+file+'"></script>';
 if(!html.includes(tag))throw Error('Missing script: '+file);
 html=html.replace(tag,()=>inline(read(file.startsWith('../')?file.slice(3):'ui/'+file)));
}
html=html.replace('<link rel="stylesheet" href="feature-help.css" />',()=>'<style>\n'+read('ui/feature-help.css')+'\n</style>');
fs.writeFileSync(output,html);console.log('Built offline web codex: '+output);
