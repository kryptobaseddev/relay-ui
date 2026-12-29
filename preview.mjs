import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const port=Number(process.env.PORT||4173)
createServer(async(req,res)=>{
 if(req.url!=='/'){res.writeHead(404).end();return}
 try{const html=await readFile('dist/index.html'); res.writeHead(200,{'Content-Type':'text/html; charset=UTF-8','Cache-Control':'no-store'});res.end(html)}catch{res.writeHead(503).end('Build the library first.')}
}).listen(port,'127.0.0.1',()=>console.log('Local: http://127.0.0.1:'+port+'/'))

