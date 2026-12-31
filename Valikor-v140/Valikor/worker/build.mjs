import {readFile,mkdir,writeFile,cp} from 'node:fs/promises';
const root = new URL('../',import.meta.url);
const read = name => readFile(new URL('worker/'+name,root),'utf8');
const plainCloudflare = process.argv.includes('--plain') || process.env.VALIKOR_PLAIN_CLOUDFLARE === '1';
const [game,manage,handler,security,storage,font,logo,windows,mac,fontLicense,roomPage,roomClient,roomServer] = await Promise.all([
  ...['game.html','manage.html','handler.mjs','security.mjs','storage.mjs'].map(read),
  readFile(new URL('worker/Birzia-Black.otf',root)),
  readFile(new URL('worker/logo.png',root)),
  readFile(new URL('worker/TaviEtHaHafetz-Windows.exe',root)),
  readFile(new URL('worker/TaviEtHaHafetz-Mac.zip',root)),
  read('Noot-OFL.txt'),read('multiplayer.html'),read('room-client.js'),read('multiplayer.mjs')
]);
await mkdir(new URL('dist/server/',root),{recursive:true});
if (!plainCloudflare) {
  await mkdir(new URL('dist/.openai/',root),{recursive:true});
  await cp(new URL('.openai/hosting.json',root),new URL('dist/.openai/hosting.json',root));
}
const encode=async n=>(await readFile(new URL('worker/'+n+'.webp',root))).toString('base64');
const assets = {musicClient:await read('music.js'),teleportClient:await read('teleport.js'),objectCSS:await read("object.css"),extraIcons:await encode("extra"),sheet:await encode('sheet'),hubPage:(await read('hub.html')).replace('</style>',await read('arc.css')+'</style>').replace('</script>',(await Promise.all(['catalog.js','boards.js','quality.js','arc.js','portal.js'].map(read))).join('\n')+'</script>'),lion:await encode('lion'),question:await encode('question'),gamePage:game,managePage:manage,fontData:font.toString('base64'),
  logoData:logo.toString('base64'),windowsData:windows.toString('base64'),macData:mac.toString('base64'),fontLicense,roomPage,roomClient:roomClient+'\n'+await read('quality.js')};
const baseObjects = game.match(/const objects = (\[[\s\S]*?\]);/);
if (!baseObjects) throw new Error("Base game object list is missing");
const declarations = Object.entries(assets).map(([key,value]) =>
  'const '+key+' = '+JSON.stringify(value)+';').join('\n');
// security.mjs is a standalone module for tests; in the bundle its helpers
// are plain declarations placed before handler.mjs so every later file
// (handler, multiplayer, mystery) can call them at request time.
const securityCode = security.replace(/^export /gm,'') + '\n' + storage.replace(/^export /gm,'');
await writeFile(new URL('dist/server/index.js',root),declarations+'\nconst baseGameObjects = '+baseObjects[1]+';\n'+securityCode+'\n'+handler+'\n'+roomServer+'\n'+(await Promise.all(['catalog.js','arc.mjs','mystery.mjs','teleport.mjs','portal.mjs'].map(read))).join('\n'));
