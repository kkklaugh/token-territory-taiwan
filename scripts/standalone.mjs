import fs from 'node:fs';
import path from 'node:path';
const dir=path.resolve('dist');
let html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
html=html.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g,(_,p)=>'<script type="module">'+fs.readFileSync(path.join(dir,p),'utf8').replace(/<\/script/gi,'<\\/script')+'</script>');
html=html.replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g,(_,p)=>'<style>'+fs.readFileSync(path.join(dir,p),'utf8')+'</style>');
fs.writeFileSync(path.join(dir,'token-territory-preview.html'),html);
