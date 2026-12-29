import {build} from 'esbuild'
import {readFileSync as read,writeFileSync,mkdirSync} from 'node:fs'
const result=await build({entryPoints:['src/main.tsx'],bundle:true,minify:true,write:false,legalComments:'inline',target:'es2022',loader:{'.svg':'dataurl','.jpg':'dataurl'},jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}})
const styles=['base','card','studio','pin','touch'].map(name=>read('src/'+name+'.css','utf8')).join('\n')
mkdirSync('dist',{recursive:true})
writeFileSync('dist/index.html','<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="relay-view" content=""><meta name="description" content="Explore 42 interactive home hub components, their responsive layouts, and their input and output contracts."><title>Relay · Home Hub Card Library</title><style>'+styles+'</style></head><body><div id="root"></div><script>'+result.outputFiles[0].text.replace(/<\\?\/script/gi,'<\\/script')+'</script></body></html>')

