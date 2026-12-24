// Lamanor Release Studio: local-only publisher using GitHub CLI authentication.
// The GitHub token remains in the developer's gh CLI credential store and is never packaged.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { isValidSemVer, compareSemVer } = require('./src/semver');
const { loadReleaseHistoryPolicy, isIgnoredLegacyVersion } = require('./tools/release-history');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);
const ROOT = __dirname;
const PORT = 43173;
const STUDIO = path.join(ROOT, 'update-studio.html');
const MAX_BODY = 18 * 1024 * 1024;
function loadConfig() {
  const file = path.join(ROOT, 'release-config.json');
  if (!fs.existsSync(file)) throw new Error('release-config.json bulunamadı. Önce update.bat dosyasını çalıştırın.');
  const c = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!/^[A-Za-z0-9_.-]+$/.test(c.owner || '') || !/^[A-Za-z0-9_.-]+$/.test(c.repo || '') || String(c.owner).startsWith('GITHUB_') || String(c.repo).startsWith('LAMANOR_')) throw new Error('release-config.json içindeki GitHub owner/repo alanları geçersiz.');
  c.branch = c.branch || 'main'; c.newsPath = c.newsPath || 'updates/news.json';
  c.manifestPath = 'updates/v2/latest.json';
  for (const p of [c.newsPath,c.manifestPath]) if (p.startsWith('/') || p.split('/').includes('..')) throw new Error('Yayın dosyası yolu geçersiz.');
  return c;
}
function send(res,status,data,type='application/json; charset=utf-8') { res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}); res.end(type.startsWith('application/json')?JSON.stringify(data):data); }
function readBody(req) { return new Promise((resolve,reject)=>{let raw='';req.on('data',c=>{raw+=c;if(raw.length>MAX_BODY){reject(new Error('İstek 18 MB sınırını aştı. Banner görsellerini HTTPS bağlantısı olarak kullanın.'));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(raw||'{}'));}catch{reject(new Error('Geçersiz JSON'));}});req.on('error',reject);}); }
let cachedGitHubToken = null;
let cachedGitHubTokenAt = 0;
async function token() {
  if (cachedGitHubToken && Date.now() - cachedGitHubTokenAt < 4 * 60 * 1000) return cachedGitHubToken;
  const {stdout}=await execFileAsync('gh',['auth','token'],{windowsHide:true,timeout:10000});
  const t=stdout.trim();
  if(!t)throw new Error('GitHub CLI oturumu bulunamadı. gh auth login çalıştırın.');
  cachedGitHubToken=t;cachedGitHubTokenAt=Date.now();
  return t;
}
function isTransientGitHubFailure(message) {
  return /HTTP (?:429|500|502|503|504)|\b(?:429|500|502|503|504)\b|rate limit|temporarily unavailable|internal server error|bad gateway|gateway timeout|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|network is unreachable/i.test(String(message || ''));
}
function ghErrorText(error) {
  return [error?.message, error?.stderr, error?.stdout, error?.code ? `exit/code: ${error.code}` : '']
    .filter(Boolean).join('\n').slice(-9000);
}
async function ghApi(url,method='GET',body) {
  const t=await token();
  let lastError;
  for(let attempt=1;attempt<=4;attempt++) {
    try {
      const response=await fetch('https://api.github.com'+url,{method,headers:{'Authorization':'Bearer '+t,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'Lamanor-Release-Studio','Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});
      const txt=await response.text();let data={};try{data=txt?JSON.parse(txt):{};}catch{}
      if(!response.ok) {
        const requestId=response.headers.get('x-github-request-id')||null;
        const error=new Error(`${data.message||`GitHub API HTTP ${response.status}`} (HTTP ${response.status}${requestId?`; GitHub Request ID: ${requestId}`:''})`);
        error.status=response.status;
        error.requestId=requestId;
        error.retryAfter=response.headers.get('retry-after')||null;
        error.documentationUrl=data.documentation_url||null;
        throw error;
      }
      return data;
    } catch(error) {
      lastError=error;
      const transient=isTransientGitHubFailure(`${error.message} ${error.status||''}`);
      if(attempt===4 || !transient) throw error;
      const retryAfterSeconds=Number(error.retryAfter);
      const waitMs=Number.isFinite(retryAfterSeconds)&&retryAfterSeconds>0
        ? Math.min(30000,retryAfterSeconds*1000)
        : 900*attempt*attempt;
      await delay(waitMs);
    }
  }
  throw lastError || new Error('GitHub API isteği tamamlanamadı.');
}
async function gh(args,timeout=120000) {
  const c=loadConfig();
  try {
    const {stdout,stderr}=await execFileAsync('gh',[...args,'-R',`${c.owner}/${c.repo}`],{cwd:ROOT,windowsHide:true,timeout,maxBuffer:16*1024*1024});
    return {stdout:stdout||'',stderr:stderr||''};
  } catch(error) {
    const wrapped=new Error(`GitHub CLI başarısız (${args.slice(0,3).join(' ')}):\n${ghErrorText(error)}`);
    wrapped.code=error.code; wrapped.stderr=error.stderr; wrapped.stdout=error.stdout; wrapped.cause=error;
    throw wrapped;
  }
}
async function ghRetry(label, args, timeout=120000, attempts=4) {
  let lastError;
  for(let attempt=1;attempt<=attempts;attempt++) {
    try { return await gh(args,timeout); }
    catch(error) {
      lastError=error;
      if(attempt>=attempts || !isTransientGitHubFailure(ghErrorText(error))) throw error;
      await delay(800*attempt*attempt);
    }
  }
  throw new Error(`${label} işlemi tamamlanamadı: ${ghErrorText(lastError)}`);
}
const compareVersions = compareSemVer;
function saveLocalVersion(version){const packagePath=path.join(ROOT,'package.json');const lockPath=path.join(ROOT,'package-lock.json');const pkg=JSON.parse(fs.readFileSync(packagePath,'utf8'));pkg.version=version;fs.writeFileSync(packagePath,JSON.stringify(pkg,null,2)+'\n','utf8');if(fs.existsSync(lockPath)){const lock=JSON.parse(fs.readFileSync(lockPath,'utf8'));lock.version=version;if(lock.packages&&lock.packages[''])lock.packages[''].version=version;fs.writeFileSync(lockPath,JSON.stringify(lock,null,2)+'\n','utf8');}}
async function readRepoJson(c,repoPath){const apiPath=`/repos/${c.owner}/${c.repo}/contents/${repoPath.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(c.branch)}`;try{const got=await ghApi(apiPath);return {data:JSON.parse(Buffer.from(got.content.replace(/\n/g,''),'base64').toString('utf8')),sha:got.sha};}catch(e){if(String(e.message).includes('Not Found'))return {data:null,sha:null};throw e;}}
async function writeRepoJson(c,repoPath,data,message){
  const apiPath=`/repos/${c.owner}/${c.repo}/contents/${repoPath.split('/').map(encodeURIComponent).join('/')}`;
  const serialized=JSON.stringify(data,null,2)+'\n';
  const encoded=Buffer.from(serialized,'utf8').toString('base64');
  let lastError=null;
  for(let attempt=1;attempt<=5;attempt++){
    // Read the current SHA immediately before PUT: the build may have taken minutes.
    const current=await readRepoJson(c,repoPath);
    if(current.data && JSON.stringify(current.data)===JSON.stringify(data))
      return {commit:null,contentSha:current.sha,alreadyCurrent:true};
    const body={message,content:encoded,branch:c.branch};
    if(current.sha)body.sha=current.sha;
    try{
      const written=await ghApi(apiPath,'PUT',body);
      const verified=await readRepoJson(c,repoPath);
      if(verified.data && JSON.stringify(verified.data)===JSON.stringify(data))
        return {commit:written.commit?.sha||null,contentSha:verified.sha};
      lastError=new Error(`${repoPath} GitHub'a yazıldı ancak geri okuma doğrulaması eşleşmedi.`);
    }catch(error){
      lastError=error;
      // A PUT may commit server-side and return HTTP 5xx. Reconcile by content first.
      const latest=await readRepoJson(c,repoPath).catch(()=>({data:null,sha:null}));
      if(latest.data && JSON.stringify(latest.data)===JSON.stringify(data))
        return {commit:null,contentSha:latest.sha,reconciled:true};
      const conflict=/409|422|sha does not match|does not match/i.test(`${error.message} ${error.status||''}`);
      if(attempt>=5 || (!conflict && !isTransientGitHubFailure(ghErrorText(error)))) throw error;
    }
    if(attempt<5)await delay(400*attempt*attempt);
  }
  throw new Error(`${repoPath} yazılamadı: ${ghErrorText(lastError)}`);
}
async function readRepoText(c,repoPath){
  const apiPath=`/repos/${c.owner}/${c.repo}/contents/${repoPath.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(c.branch)}`;
  try { const got=await ghApi(apiPath); return {text:Buffer.from(String(got.content||'').replace(/\n/g,''),'base64').toString('utf8'),sha:got.sha}; }
  catch(error){ if(String(error.message).includes('Not Found')) return {text:null,sha:null}; throw error; }
}
async function writeRepoText(c,repoPath,text,message){
  const apiPath=`/repos/${c.owner}/${c.repo}/contents/${repoPath.split('/').map(encodeURIComponent).join('/')}`;
  for(let attempt=1;attempt<=5;attempt++){
    const current=await readRepoText(c,repoPath);
    const body={message,content:Buffer.from(String(text),'utf8').toString('base64'),branch:c.branch};
    if(current.sha)body.sha=current.sha;
    try{
      const written=await ghApi(apiPath,'PUT',body);
      const verified=await readRepoText(c,repoPath);
      if(verified.text!==String(text))throw new Error(`${repoPath} yazıldı ancak GitHub Contents API geri okuması eşleşmedi.`);
      return {commit:written.commit?.sha||null,contentSha:verified.sha};
    }catch(error){
      const latest=await readRepoText(c,repoPath).catch(()=>({text:null,sha:null}));
      if(latest.text===String(text))return {commit:null,contentSha:latest.sha};
      if(attempt>=5 || (!(/409|422|sha does not match|does not match/i.test(`${error.message} ${error.status||''}`)) && !isTransientGitHubFailure(ghErrorText(error))))throw error;
      await delay(attempt*500);
    }
  }
  throw new Error(`${repoPath} yazılamadı.`);
}
function delay(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
function publicJsonUrls(c,repoPath){
  const owner=encodeURIComponent(c.owner),repo=encodeURIComponent(c.repo),branch=encodeURIComponent(c.branch||'main');
  const file=repoPath.split('/').map(encodeURIComponent).join('/');
  // Only GitHub Raw is authoritative. jsDelivr may serve deleted files from a stale branch cache.
  return [`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${file}`];
}
async function verifyPublicJson(c,repoPath,expected){
  const urls=publicJsonUrls(c,repoPath);let lastError='henüz yanıt alınmadı';
  for(let attempt=1;attempt<=6;attempt++){
    for(const base of urls){
      try{
        const response=await fetch(`${base}?_lamanor_verify=${Date.now()}-${attempt}`,{cache:'no-store',headers:{'Cache-Control':'no-cache','Pragma':'no-cache','User-Agent':'Lamanor-Release-Studio'},signal:AbortSignal.timeout(12000)});
        if(!response.ok)throw new Error(`HTTP ${response.status}`);
        const data=await response.json();
        const matches=expected.version?String(data.version||'')===String(expected.version):String(data.updatedAt||'')===String(expected.updatedAt||'');
        const shaOk = !expected.sha256 || String(data.sha256 || '').toLowerCase() === String(expected.sha256).toLowerCase();
        const blockmapOk = !expected.blockmapSha256 || (String(data.blockmapSha256 || '').toLowerCase() === String(expected.blockmapSha256).toLowerCase() && String(data.blockmapName || '') === String(expected.blockmapName || ''));
        if(matches&&shaOk&&blockmapOk)return {ok:true,host:new URL(base).hostname,attempt};
        lastError=`${new URL(base).hostname} yanıtı henüz beklenen ${expected.version||expected.updatedAt} değerini ve asset doğrulamasını göstermiyor`;
      }catch(e){lastError=`${new URL(base).hostname}: ${e.message}`;}
    }
    if(attempt<6)await delay(1000*attempt);
  }
  throw new Error(`${repoPath} GitHub'a yazıldı ancak GitHub Raw kaynağından doğrulanamadı. Son kontrol: ${lastError}. Yayın tamamlandı kabul edilmedi.`);
}
async function verifyPublicText(c,repoPath,expectedFragments){
  const urls=publicJsonUrls(c,repoPath);let lastError='henüz yanıt alınmadı';
  for(let attempt=1;attempt<=6;attempt++){
    for(const base of urls){
      try{
        const response=await fetch(`${base}?_lamanor_verify=${Date.now()}-${attempt}`,{cache:'no-store',headers:{'Cache-Control':'no-cache','Pragma':'no-cache','User-Agent':'Lamanor-Release-Studio'},signal:AbortSignal.timeout(12000)});
        if(!response.ok)throw new Error(`HTTP ${response.status}`);
        const text=await response.text();
        const missing=(expectedFragments||[]).filter(fragment=>!text.includes(String(fragment)));
        if(!missing.length)return {ok:true,host:new URL(base).hostname,attempt};
        lastError=`${new URL(base).hostname} dosyasında beklenen alanlar yok: ${missing.join(', ')}`;
      }catch(error){lastError=`${new URL(base).hostname}: ${error.message}`;}
    }
    if(attempt<6)await delay(1000*attempt);
  }
  throw new Error(`${repoPath} yayınlandı ancak GitHub Raw doğrulaması başarısız. Son kontrol: ${lastError}`);
}
function sha256File(filePath){
  return new Promise((resolve,reject)=>{
    const hash=crypto.createHash('sha256');const stream=fs.createReadStream(filePath);
    stream.on('data',chunk=>hash.update(chunk));stream.on('error',reject);stream.on('end',()=>resolve(hash.digest('hex')));
  });
}
function sha512FileBase64(filePath){
  return new Promise((resolve,reject)=>{
    const hash=crypto.createHash('sha512');const stream=fs.createReadStream(filePath);
    stream.on('data',chunk=>hash.update(chunk));stream.on('error',reject);stream.on('end',()=>resolve(hash.digest('base64')));
  });
}
function quoteYaml(value){return JSON.stringify(String(value));}
function buildGenericUpdateYaml(version,assetUrl,assetName,size,sha512,releaseDate){
  return [
    `version: ${quoteYaml(version)}`,
    'files:',
    `  - url: ${quoteYaml(assetUrl)}`,
    `    sha512: ${quoteYaml(sha512)}`,
    `    size: ${Number(size)}`,
    `path: ${quoteYaml(assetName)}`,
    `sha512: ${quoteYaml(sha512)}`,
    `releaseDate: ${quoteYaml(releaseDate)}`,
    ''
  ].join('\n');
}
async function getHighestPublishedVersion(c, includePrereleases=true){
  let highest=null;
  let releaseCount=0;
  let tagCount=0;
  let ignoredLegacyCount=0;
  const historyPolicy=loadReleaseHistoryPolicy();
  const consider = rawValue => {
    const raw=String(rawValue||'').replace(/^v/i,'');
    if(!isValidSemVer(raw))return;
    // Only the explicitly archived legacy version is excluded. Every other
    // Release/tag continues to consume its SemVer and prevents accidental reuse.
    if(isIgnoredLegacyVersion(raw,historyPolicy)){
      ignoredLegacyCount++;
      return;
    }
    const parsed=require('./src/semver').parseSemVer(raw);
    if(!includePrereleases && parsed.prerelease.length)return;
    if(!highest || compareVersions(raw,highest)>0)highest=raw;
  };
  // Releases and Git refs are separate GitHub records. An orphan tag still consumes
  // a version number and must never be reused for a different binary.
  for(let page=1;page<=10;page++){
    const releases=await ghApi(`/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/releases?per_page=100&page=${page}`);
    if(!Array.isArray(releases))throw new Error('GitHub Release listesi beklenen biçimde değil.');
    releaseCount+=releases.length;
    for(const release of releases){if(release?.draft)continue;consider(release?.tag_name);}
    if(releases.length<100)break;
  }
  for(let page=1;page<=10;page++){
    const tags=await ghApi(`/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/tags?per_page=100&page=${page}`);
    if(!Array.isArray(tags))throw new Error('GitHub tag listesi beklenen biçimde değil.');
    tagCount+=tags.length;
    for(const tag of tags)consider(tag?.name);
    if(tags.length<100)break;
  }
  return {
    version:highest,
    count:releaseCount+tagCount,
    releaseCount,
    tagCount,
    ignoredLegacyVersions:[...historyPolicy.ignoredLegacyVersions],
    ignoredLegacyCount
  };
}
async function getReleaseByTag(tag){
  const c=loadConfig();
  const endpoint=`/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/releases/tags/${encodeURIComponent(tag)}`;
  try{
    const release=await ghApi(endpoint);
    return {
      id:release.id,tagName:release.tag_name,uploadUrl:release.upload_url||null,assets:(release.assets||[]).map(asset=>({
        id:asset.id,name:asset.name,size:Number(asset.size),state:asset.state||null,
        url:asset.url,browserDownloadUrl:asset.browser_download_url
      })),body:release.body||'',isPrerelease:!!release.prerelease,isDraft:!!release.draft,
      url:release.html_url||null,targetCommitish:release.target_commitish||null
    };
  }catch(error){
    if(error.status===404||/Not Found|HTTP 404|release .*not found/i.test(ghErrorText(error)))return null;
    throw error;
  }
}
function releaseFingerprint(release){
  return (String(release?.body||'').match(/<!--\s*LAMANOR_SOURCE_FINGERPRINT:([a-f0-9]{64})\s*-->/i)||[])[1]||'';
}
function assertReleaseIdentity(release,tag,isPrerelease,sourceFingerprint){
  if(!release)throw new Error(`${tag} GitHub Release kaydı bulunamadı.`);
  if(release.tagName && release.tagName!==tag)throw new Error(`GitHub beklenmeyen Release etiketi döndürdü: ${release.tagName}.`);
  if(release.isDraft)throw new Error(`${tag} Release hâlâ taslak; taslak yayın kullanıcılara sunulamaz.`);
  if(Boolean(release.isPrerelease)!==Boolean(isPrerelease))throw new Error(`${tag} Release Beta/Stable işareti sürüm türüyle uyuşmuyor.`);
  const previous=releaseFingerprint(release);
  if(!previous || previous.toLowerCase()!==String(sourceFingerprint).toLowerCase()){
    const assets=(release.assets||[]).map(item=>item.name).join(', ')||'asset yok';
    throw new Error(`GitHub'da ${tag} zaten mevcut ancak kaynak parmak izi farklı veya eksik. Tarihsel Release korunuyor; üzerine yazılmadı. Varlıklar: ${assets}. Yeni sürüm numarası seçin.`);
  }
  return release;
}
async function ensureReleaseExists(c,tag,version,isPrerelease,notes,sourceFingerprint,sourceCommitSha){
  for(let attempt=1;attempt<=4;attempt++){
    const existing=await getReleaseByTag(tag);
    if(existing)return assertReleaseIdentity(existing,tag,isPrerelease,sourceFingerprint);
    try{
      await ghApi(`/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/releases`,'POST',{
        tag_name:tag,target_commitish:sourceCommitSha||c.branch,name:`Lamanor Launcher ${version}`,
        body:notes,draft:false,prerelease:Boolean(isPrerelease),make_latest:isPrerelease?'false':'true',generate_release_notes:false
      });
    }catch(error){
      // On a 5xx the create may have succeeded. On a second POST GitHub may answer
      // 422 because the tag/release already exists. Both cases are reconciled by tag.
      const reconciled=await getReleaseByTag(tag).catch(()=>null);
      if(reconciled)return assertReleaseIdentity(reconciled,tag,isPrerelease,sourceFingerprint);
      const validationConflict=/422|already_exists|already exists|Validation Failed/i.test(`${error.message} ${error.status||''}`);
      if(attempt>=4 || (!validationConflict && !isTransientGitHubFailure(ghErrorText(error))))throw error;
      await delay(1000*attempt*attempt);
    }
    const created=await getReleaseByTag(tag);
    if(created)return assertReleaseIdentity(created,tag,isPrerelease,sourceFingerprint);
  }
  throw new Error(`${tag} Release kaydı dört denemeden sonra GitHub'da doğrulanamadı.`);
}
function buildReleaseNotes(version,item,channel,sourceFingerprint){
  const lines=[`# Lamanor Launcher ${version}`,``];
  // Keep the machine-readable identity marker at the top so a long human release
  // note cannot truncate it and make safe retries impossible.
  if (/^[a-f0-9]{64}$/i.test(String(sourceFingerprint||'')))
    lines.push(`<!-- LAMANOR_SOURCE_FINGERPRINT:${String(sourceFingerprint).toLowerCase()} -->`,``);
  lines.push(String(item?.title||`Lamanor Launcher ${version} güncellemesi`),``);
  if(item?.lead)lines.push(String(item.lead).trim(),``);
  if(Array.isArray(item?.bullets)&&item.bullets.length){
    lines.push('## Değişiklikler');
    for(const bullet of item.bullets){
      const text=typeof bullet==='string'?bullet:String(bullet?.text||bullet?.title||'').trim();
      if(text)lines.push(`- ${bullet?.prefix?`**${String(bullet.prefix)}** `:''}${text}`);
    }
    lines.push('');
  }
  if(item?.callout)lines.push(`> ${String(item.callout).trim()}`,``);
  lines.push(`Kanal: ${channel==='beta'?'Beta':'Kararlı'}`);
  return lines.join('\n').slice(0,12000);
}
function getAppSourceFingerprint(){
  const files=[];
  for(const name of ['main.js','preload.js','index.html','package.json','package-lock.json'])if(fs.existsSync(path.join(ROOT,name)))files.push(name);
  const srcRoot=path.join(ROOT,'src');
  function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const full=path.join(dir,entry.name);if(entry.isDirectory())walk(full);else if(entry.isFile()&&!entry.name.endsWith('.map')&&path.relative(ROOT,full).replace(/\\/g,'/')!=='src/icon.ico')files.push(path.relative(ROOT,full).replace(/\\/g,'/'));}}
  if(fs.existsSync(srcRoot))walk(srcRoot);
  const hash=crypto.createHash('sha256');
  for(const rel of files.sort()){
    hash.update(rel+'\0');hash.update(fs.readFileSync(path.join(ROOT,rel)));hash.update('\0');
  }
  return {sha256:hash.digest('hex'),fileCount:files.length,files};
}
async function verifyReleaseAsset(c,tag,assetName,expectedSize,expectedSha256){
  const info=await getReleaseByTag(tag);
  if(!info)throw new Error(`GitHub Release ${tag} varlık doğrulamasından önce kayboldu veya okunamadı.`);
  if(info.tagName&&info.tagName!==tag)throw new Error(`GitHub yanlış Release etiketini döndürdü: beklenen ${tag}, gelen ${info.tagName}.`);
  const expectedPrerelease=require('./src/semver').parseSemVer(tag.replace(/^v/i,'')).prerelease.length>0;
  if(Boolean(info.isPrerelease)!==expectedPrerelease)throw new Error(`GitHub Release ön sürüm işareti ${tag} için beklenen değerle eşleşmiyor.`);
  const asset=(info.assets||[]).find(x=>x.name===assetName);
  if(!asset)throw new Error(`GitHub Release ${tag} içinde ${assetName} dosyası bulunamadı.`);
  if(Number(asset.size)!==Number(expectedSize))throw new Error(`GitHub Release dosya boyutu eşleşmiyor. Yerel: ${expectedSize}, GitHub: ${asset.size}.`);
  const downloadUrl=`https://github.com/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(assetName)}`;
  const response=await fetch(downloadUrl,{redirect:'follow',headers:{'Cache-Control':'no-cache','User-Agent':'Lamanor-Release-Studio'},signal:AbortSignal.timeout(15*60*1000)});
  if(!response.ok)throw new Error(`GitHub Release varlığı indirilebilir değil: HTTP ${response.status}.`);
  const finalHost=new URL(response.url).hostname;
  if(!['github.com','objects.githubusercontent.com','release-assets.githubusercontent.com'].includes(finalHost))throw new Error(`GitHub Release indirme yönlendirmesi güvenilmeyen alana gitti: ${finalHost}`);
  if(!response.body)throw new Error('GitHub Release varlığının indirme gövdesi boş.');
  const digest=crypto.createHash('sha256');let downloadedSize=0;
  for await(const chunk of response.body){downloadedSize+=chunk.length;digest.update(chunk);}
  const remoteSha256=digest.digest('hex');
  if(downloadedSize!==Number(expectedSize))throw new Error(`GitHub'dan indirilen varlık boyutu eşleşmiyor. Beklenen: ${expectedSize}, gelen: ${downloadedSize}.`);
  if(remoteSha256.toLowerCase()!==String(expectedSha256).toLowerCase())throw new Error(`GitHub Release içindeki ${assetName} SHA-256 doğrulamasından geçemedi. Manifest güncellenmedi.`);
  return {url:info.url||null,isPrerelease:!!info.isPrerelease,assetName:asset.name,size:Number(asset.size),sha256:remoteSha256,downloadedSize};
}
async function updateReleaseMetadata(c, tag, releaseId, version, isPrerelease, notes, sourceFingerprint) {
  if (!releaseId) throw new Error(`${tag} Release kimliği alınamadı; yayın güvenli biçimde güncellenemiyor.`);
  const body = {
    tag_name: tag,
    name: `Lamanor Launcher ${version}`,
    body: notes,
    draft: false,
    prerelease: Boolean(isPrerelease),
    make_latest: isPrerelease ? 'false' : 'true'
  };
  await ghApi(`/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/releases/${releaseId}`, 'PATCH', body);
  const verified = await getReleaseByTag(tag);
  if (!verified || verified.id !== releaseId || verified.isDraft || verified.isPrerelease !== Boolean(isPrerelease)) {
    throw new Error(`${tag} Release metadata güncellendi ancak GitHub'dan geri okuma doğrulaması başarısız.`);
  }
  if (releaseFingerprint(verified).toLowerCase() !== String(sourceFingerprint).toLowerCase()) {
    throw new Error(`${tag} Release kaynak parmak izi doğrulaması başarısız.`);
  }
  return verified;
}

async function deleteIncompleteReleaseAsset(c, assetId) {
  if (!Number.isSafeInteger(Number(assetId)) || Number(assetId) <= 0) return;
  await ghApi(`/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/releases/assets/${Number(assetId)}`, 'DELETE');
}

async function ensureReleaseAssetUploaded(c, tag, setupPath, setupName, expectedSize, expectedSha256, assetLabel = 'Release varlığı') {
  // A release upload is retried only after checking whether the previous request
  // actually succeeded. This avoids duplicate POSTs after GitHub 5xx/timeouts.
  const uploadUrl = `https://uploads.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/releases`;
  let lastError = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    let release = await getReleaseByTag(tag);
    if (!release || !release.id) throw new Error(`${tag} Release varlık yüklemesinden önce GitHub'da bulunamadı.`);
    const existing = (release.assets || []).find(asset => asset.name === setupName);
    if (existing) {
      if (existing.state === 'uploaded' && Number(existing.size) === Number(expectedSize)) {
        try {
          const verified = await verifyReleaseAsset(c, tag, setupName, expectedSize, expectedSha256);
          return { ...verified, alreadyUploaded: true };
        } catch (error) {
          throw new Error(`${tag} içinde aynı adlı ${assetLabel} zaten var ancak beklenen dosya değil. Üzerine yazmadım; güvenli yayın için yeni sürüm etiketi kullanın veya yalnızca bu bozuk taslak asset'i GitHub'da inceleyip temizleyin. Ayrıntı: ${error.message}`);
        }
      }
      if (existing.state === 'starter') {
        // GitHub documents that an upstream 502 can leave a starter asset.
        // Remove only that incomplete asset belonging to this exact release.
        await deleteIncompleteReleaseAsset(c, existing.id);
        release = await getReleaseByTag(tag);
      } else {
        throw new Error(`${tag} Release içinde ${setupName} adlı mevcut ${assetLabel} var (state=${existing.state || 'unknown'}, size=${existing.size}). Güvenlik için üzerine yazılmadı.`);
      }
    }

    const tokenValue = await token();
    const target = `${uploadUrl}/${release.id}/assets?name=${encodeURIComponent(setupName)}`;
    let response = null;
    try {
      const stream = fs.createReadStream(setupPath);
      response = await fetch(target, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${tokenValue}`,
          'Accept': 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Lamanor-Release-Studio',
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(expectedSize)
        },
        body: stream,
        duplex: 'half',
        signal: AbortSignal.timeout(20 * 60 * 1000)
      });
      const responseText = await response.text();
      let responseData = {};
      try { responseData = responseText ? JSON.parse(responseText) : {}; } catch {}
      if (!response.ok) {
        const error = new Error(`GitHub Release asset upload HTTP ${response.status}: ${responseData.message || responseText.slice(0, 1200) || response.statusText}`);
        error.status = response.status;
        error.retryAfter = response.headers.get('retry-after');
        throw error;
      }
    } catch (error) {
      lastError = error;
      // The server may have accepted all bytes even if the response was lost.
      const after = await getReleaseByTag(tag).catch(() => null);
      const committedAsset = (after?.assets || []).find(asset => asset.name === setupName);
      if (committedAsset?.state === 'uploaded' && Number(committedAsset.size) === Number(expectedSize)) {
        const verified = await verifyReleaseAsset(c, tag, setupName, expectedSize, expectedSha256);
        return { ...verified, reconciled: true };
      }
      if (committedAsset?.state === 'starter') {
        await deleteIncompleteReleaseAsset(c, committedAsset.id).catch(() => {});
      } else if (committedAsset) {
        throw new Error(`${tag} için yükleme sonrası aynı adlı asset bulundu ancak durumu/boyutu beklenenden farklı: state=${committedAsset.state}, size=${committedAsset.size}. Otomatik üzerine yazma yapılmadı.`);
      }
      const transient = isTransientGitHubFailure(`${error.message} ${error.status || ''}`);
      if (attempt >= 5 || !transient) throw error;
      const retryAfter = Number(error.retryAfter);
      await delay(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(30000, retryAfter * 1000) : 1000 * attempt * attempt);
      continue;
    }

    const verified = await verifyReleaseAsset(c, tag, setupName, expectedSize, expectedSha256);
    return { ...verified, uploaded: true };
  }
  throw new Error(`${tag} ${assetLabel} beş denemeden sonra yüklenemedi: ${ghErrorText(lastError)}`);
}

async function syncPackagedRemoteConfig() {
  if (process.platform !== 'win32') return;
  await execFileAsync('powershell.exe',['-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(ROOT,'tools','sync_release_config.ps1'),'-Root',ROOT],{cwd:ROOT,windowsHide:true,timeout:30000,maxBuffer:2*1024*1024});
}
function stableJsonValue(value) {
  if (Array.isArray(value)) return value.map(stableJsonValue);
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) out[key] = stableJsonValue(value[key]);
    return out;
  }
  return value;
}
function normalizePackageForSourceSync(relativePath, value) {
  const clone = JSON.parse(JSON.stringify(value));
  // Release Studio changes only these version fields while producing a new build.
  // All build settings, scripts and dependency declarations must still match main.
  if (relativePath === 'package.json') clone.version = '__LAMANOR_RELEASE_VERSION__';
  if (relativePath === 'package-lock.json') {
    clone.version = '__LAMANOR_RELEASE_VERSION__';
    if (clone.packages && clone.packages['']) clone.packages[''].version = '__LAMANOR_RELEASE_VERSION__';
  }
  return JSON.stringify(stableJsonValue(clone));
}
function gitBlobSha256(buffer) {
  // GitHub Git Trees use Git's SHA-1 blob object identity (not a raw-file SHA-1).
  return crypto.createHash('sha1').update(`blob ${buffer.length}\0`).update(buffer).digest('hex');
}
function getReleaseSourceFiles() {
  const files = ['main.js', 'preload.js', 'index.html', 'package.json', 'package-lock.json'];
  const srcRoot = path.join(ROOT, 'src');
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && !entry.name.endsWith('.map') && path.relative(ROOT, absolute).replace(/\\/g, '/') !== 'src/icon.ico') files.push(path.relative(ROOT, absolute).replace(/\\/g, '/'));
    }
  }
  if (fs.existsSync(srcRoot)) walk(srcRoot);
  return [...new Set(files)].sort();
}
async function getRemoteSourceTree(c) {
  const owner = encodeURIComponent(c.owner), repo = encodeURIComponent(c.repo);
  const commit = await ghApi(`/repos/${owner}/${repo}/commits/${encodeURIComponent(c.branch)}`);
  const treeSha = commit?.commit?.tree?.sha;
  if (!treeSha) throw new Error(`GitHub ${c.branch} dalının commit/tree SHA değeri alınamadı.`);
  const tree = await ghApi(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`);
  if (tree.truncated) throw new Error('GitHub kaynak ağacı API yanıtı kesildi; güvenli kaynak eşleştirmesi yapılamadı.');
  return {
    commitSha: commit.sha,
    treeSha,
    entries: new Map((tree.tree || []).filter(item => item.type === 'blob').map(item => [item.path, item.sha]))
  };
}
async function assertRemoteSourceBaseVersion(c, localVersion) {
  const localPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const localLock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));
  const remotePkg = await readRepoJson(c, 'package.json');
  const remoteLock = await readRepoJson(c, 'package-lock.json');
  if (!remotePkg.data || !remoteLock.data) {
    throw new Error(`Yayın engellendi: GitHub ${c.branch} dalında package.json veya package-lock.json okunamadı.`);
  }
  if (normalizePackageForSourceSync('package.json', localPkg) !== normalizePackageForSourceSync('package.json', remotePkg.data)) {
    throw new Error(`Yayın güvenlik kontrolü durduruldu: yerel package.json ile GitHub ${c.branch}/package.json ayarları farklı. Sürüm numarası farkı tolere edilir; build ayarları ve bağımlılıklar aynı olmalıdır. Önce uygulama kaynaklarını GitHub ${c.branch} dalına gönderin.`);
  }
  if (normalizePackageForSourceSync('package-lock.json', localLock) !== normalizePackageForSourceSync('package-lock.json', remoteLock.data)) {
    throw new Error(`Yayın güvenlik kontrolü durduruldu: package-lock.json GitHub ${c.branch} ile yerel bilgisayarda farklı. Yerel package-lock.json dosyasını gözden geçirip kasıtlı değişikliği GitHub ${c.branch} dalına gönderin. npm ci yalnızca lockfile ile kurulum yapar; lockfile üretmez.`);
  }
  const remote = await getRemoteSourceTree(c);
  const mismatches = [];
  const localSourceFiles = getReleaseSourceFiles().filter(relativePath => relativePath !== 'package.json' && relativePath !== 'package-lock.json');
  const localSourceSet = new Set(localSourceFiles);
  for (const relativePath of localSourceFiles) {
    const absolute = path.join(ROOT, relativePath);
    if (!fs.existsSync(absolute)) { mismatches.push(`${relativePath} (yerelde eksik)`); continue; }
    const localSha = gitBlobSha256(fs.readFileSync(absolute));
    const remoteSha = remote.entries.get(relativePath);
    if (!remoteSha || remoteSha.toLowerCase() !== localSha.toLowerCase()) mismatches.push(relativePath);
  }
  // electron-builder includes src/**/* in app.asar. Checking only local files
  // would miss stale/extra remote src files that are still shipped to users.
  // Compare the complete managed src tree in both directions, excluding only
  // src/icon.ico because it is generated locally by the Windows build script.
  const remoteManagedSrc = [...remote.entries.keys()].filter(relativePath =>
    relativePath.startsWith('src/') && !relativePath.endsWith('.map') && relativePath !== 'src/icon.ico'
  );
  for (const relativePath of remoteManagedSrc) {
    if (!localSourceSet.has(relativePath)) mismatches.push(`${relativePath} (GitHub'da fazladan; yerelde yok)`);
  }
  if (mismatches.length) {
    const shown = mismatches.slice(0, 12).join(', ');
    const more = mismatches.length > 12 ? ` ve ${mismatches.length - 12} dosya daha` : '';
    throw new Error(`Yayın engellendi: yerel uygulama kaynakları GitHub ${c.branch} ile aynı değil (${shown}${more}). Önce bu kaynak dosyalarını GitHub ${c.branch} dalına gönderin. Hiçbir Release, tag, manifest veya duyuru değiştirilmedi.`);
  }
  const lockVersion = String(localLock.version || localLock.packages?.['']?.version || '');
  if (String(localPkg.version) !== String(localVersion) || !isValidSemVer(lockVersion)) {
    throw new Error('Yerel package.json/package-lock.json sürüm bütünlüğü geçersiz.');
  }
  return {
    version: String(remotePkg.data.version || ''),
    commitSha: remote.commitSha,
    treeSha: remote.treeSha,
    packageSha: remotePkg.sha,
    lockSha: remoteLock.sha,
    verifiedFiles: getReleaseSourceFiles().length
  };
}

async function publishAppUpdate(requestedVersion, newsItem) {
  const c = loadConfig();
  await syncPackagedRemoteConfig();
  const packagePath = path.join(ROOT, 'package.json');
  const lockPath = path.join(ROOT, 'package-lock.json');
  const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  const version = String(requestedVersion || '').trim();
  const historyPolicy = loadReleaseHistoryPolicy();
  if (!isValidSemVer(version)) throw new Error('Launcher sürümü geçersiz SemVer. Örnek: 0.1.3 veya 0.1.3-beta.1.');
  if (compareVersions(version, historyPolicy.baselineVersion) <= 0) {
    throw new Error(`Yeni yayın ${historyPolicy.baselineVersion} tabanından büyük olmalı. İlk önerilen Stable: 0.1.3; Beta: 0.1.3-beta.1.`);
  }
  if (!pkg.dependencies?.['electron-updater']) throw new Error('Yeni güncelleme motoru package.json dependencies içinde electron-updater içermiyor. update.bat ile bağımlılıkları yenileyin.');
  if (!fs.existsSync(path.join(ROOT,'node_modules','electron-updater','package.json'))) throw new Error('electron-updater node_modules içinde yok. Önce npm ci işlemini tamamlayın; yayın paneli daha sonra update.bat ile açılır.');
  const remoteSource=await assertRemoteSourceBaseVersion(c,pkg.version);

  const announcementLabel = String(newsItem?.channel || 'Kararlı Sürüm');
  if (announcementLabel === 'Sunucu Sürümü') throw new Error('Sunucu Sürümü istemci uygulama paketi yayınlamaz; yalnızca duyuru dosyasını günceller.');
  const isPrerelease = version.split('+')[0].includes('-');
  if (announcementLabel === 'Beta Sürümü' && !isPrerelease) throw new Error('Beta Sürümü seçildi. Sürüm alanına 0.1.3-beta.1 gibi -beta ön eki olan bir sürüm yazın.');
  if (announcementLabel === 'Kararlı Sürüm' && isPrerelease) throw new Error('Kararlı Sürüm seçildi. Sürüm numarası -beta veya -rc gibi ön sürüm eki içermemeli.');
  if (!['Kararlı Sürüm', 'Beta Sürümü', 'Zorunlu Sürüm'].includes(announcementLabel)) throw new Error('Duyuru etiketi geçersiz.');
  const channel = isPrerelease ? 'beta' : 'stable';
  const mandatory = announcementLabel === 'Zorunlu Sürüm';
  const manifestPath = isPrerelease ? 'updates/v2/latest-beta.json' : c.manifestPath;
  const current = await readRepoJson(c, manifestPath);
  const baseline = String(current.data?.version || '');
  if (!current.data || !isValidSemVer(baseline)) {
    throw new Error(`${manifestPath} içinde geçerli başlangıç manifesti yok. Önce node tools/reset-release-history.js --confirm ${historyPolicy.baselineVersion} komutuyla stable/beta baseline oluşturun.`);
  }
  if (current.data.channel !== channel) throw new Error(`${manifestPath} kanal alanı '${current.data.channel || '(boş)'}'; beklenen '${channel}'.`);
  if (current.data.channelState !== 'baseline' && current.data.channelState !== 'published') {
    throw new Error(`${manifestPath} channelState alanı baseline/published değil. Eski yayın geçmişi kontrollü sıfırlanmalı: node tools/reset-release-history.js --confirm ${historyPolicy.baselineVersion}`);
  }
  if (current.data.channelState === 'baseline' && (baseline !== historyPolicy.baselineVersion || current.data.baselineVersion !== historyPolicy.baselineVersion || current.data.mandatory !== false)) {
    throw new Error(`${manifestPath} baseline manifesti ${historyPolicy.baselineVersion} politikasıyla eşleşmiyor. Sürüm geçmişi reset adımını yeniden kontrol edin.`);
  }
  if (isIgnoredLegacyVersion(baseline, historyPolicy)) {
    throw new Error(`${manifestPath} eski ${baseline} sürümünde kalmış. Tarihsel Release/tag kayıtlarını silmeden feed reset aracını çalıştırın.`);
  }
  if (compareVersions(version, baseline) <= 0) throw new Error(`${channel} kanal sürümü ${version}, mevcut manifest ${baseline} sürümünden büyük olmalı.`);

  // Safety: SemVer high-water mark includes GitHub Releases and tags, not only
  // JSON pointers. This prevents reusing a version already associated with a build.
  const releaseHighWater = await getHighestPublishedVersion(c, true);
  if (releaseHighWater.version && compareVersions(version, releaseHighWater.version) <= 0) {
    throw new Error(`Sürüm geriye gidemez. GitHub'daki en yüksek tarihsel Release ${releaseHighWater.version}; seçtiğiniz ${version}. Daha yüksek yeni bir SemVer seçin; daha önce kullanılmış sürüm numarası yeniden kullanılmamalıdır.`);
  }

  // The version is applied to package.json and the lock root before the full NSIS installer is built.
  saveLocalVersion(version);
  await execFileAsync(process.execPath, [path.join(ROOT, 'tools', 'check-project.js')], { cwd: ROOT, windowsHide: true, timeout: 90000, maxBuffer: 6 * 1024 * 1024 });
  if (process.platform === 'win32') {
    await execFileAsync('powershell.exe', ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'tools', 'build_icon.ps1'), '-Png', path.join(ROOT, 'src', 'icon.png'), '-Ico', path.join(ROOT, 'src', 'icon.ico')], { cwd: ROOT, windowsHide: true, timeout: 60000, maxBuffer: 2 * 1024 * 1024 });
  }
  const dist = path.join(ROOT, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  try {
    const cmd = process.platform === 'win32' ? 'cmd.exe' : 'npm';
    const args = process.platform === 'win32' ? ['/d','/s','/c','npm run build:win'] : ['run','build:win'];
    await execFileAsync(cmd, args, { cwd: ROOT, windowsHide: true, timeout: 25 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 });
  } catch (error) {
    const detail = ghErrorText(error);
    throw new Error(`NSIS tam kurulum paketi üretilemedi. Hiçbir GitHub manifesti veya duyuru yayınlanmadı.\\n${detail}`);
  }

  const setupName = `Lamanor-Launcher-${version}-Setup.exe`;
  const setupPath = path.join(dist,setupName);
  if(!fs.existsSync(setupPath))throw new Error(`electron-builder NSIS çıktısı bulunamadı: ${setupPath}`);
  if (process.env.LAMANOR_REQUIRE_VALID_SIGNATURE === '1') {
    if (process.platform !== 'win32') throw new Error('İmzalı yayın yalnızca Windows runner üzerinde üretilebilir.');
    const verifyScript = "$sig = Get-AuthenticodeSignature -LiteralPath $env:LAMANOR_SETUP_TO_VERIFY; if ($sig.Status -ne 'Valid' -or -not $sig.SignerCertificate) { throw \"Setup.exe Authenticode imzası geçerli değil: $($sig.Status)\" }; Write-Output $sig.SignerCertificate.Subject";
    try {
      const verifiedSignature = await execFileAsync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', verifyScript], { cwd: ROOT, windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024, env: { ...process.env, LAMANOR_SETUP_TO_VERIFY: setupPath } });
      log(`Windows imzası doğrulandı: ${String(verifiedSignature.stdout || '').trim().slice(0, 240)}`);
    } catch (signatureError) {
      throw new Error(`Yayın güvenlik kapısı: Setup.exe geçerli Authenticode imzası taşımıyor. Dosya GitHub'a yüklenmedi. ${ghErrorText(signatureError)}`);
    }
  }
  const setupStat=fs.statSync(setupPath);
  if(setupStat.size<10*1024*1024)throw new Error(`NSIS Setup beklenenden küçük: ${setupStat.size} byte. Eksik veya hatalı kurulum paketi yayınlanmayacak.`);
  const blockmapName = `${setupName}.blockmap`;
  const blockmapPath = `${setupPath}.blockmap`;
  if (!fs.existsSync(blockmapPath)) throw new Error(`Diferansiyel güncelleme için Blockmap üretilemedi: ${blockmapPath}. differentialPackage ve Windows derleme çıktısını kontrol edin.`);
  const blockmapStat = fs.statSync(blockmapPath);
  if (!blockmapStat.isFile() || blockmapStat.size < 32 || blockmapStat.size > 25 * 1024 * 1024) throw new Error(`Blockmap boyutu/geçerliliği beklenen aralıkta değil: ${blockmapStat.size} byte.`);

  // NSIS full installer remains the recovery fallback. The blockmap is a companion
  // asset used by electron-updater to fetch only changed package blocks.
  const setupSha256=await sha256File(setupPath);
  const setupSha512=await sha512FileBase64(setupPath);
  const blockmapSha256=await sha256File(blockmapPath);
  const source=getAppSourceFingerprint();
  const tag=`v${version}`;
  const releaseNotes=buildReleaseNotes(version,newsItem,channel,source.sha256);
  const prior=await getReleaseByTag(tag);
  // Detect a non-v-prefixed legacy tag; never duplicate the same SemVer tag.
  if(!prior && version!==tag){
    try{await ghApi(`/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/git/ref/tags/${encodeURIComponent(version)}`);throw new Error(`GitHub'da '${version}' biçiminde eski tag zaten var. v${version} oluşturulmadı; mevcut tag silinmedi.`);}
    catch(error){if(/zaten var/.test(error.message))throw error;if(!/Not Found|HTTP 404/i.test(error.message))throw error;}
  }
  let existingRelease=prior;
  if(existingRelease){
    assertReleaseIdentity(existingRelease,tag,isPrerelease,source.sha256);
  }else{
    existingRelease=await ensureReleaseExists(c,tag,version,isPrerelease,releaseNotes,source.sha256,remoteSource.commitSha);
  }
  // All Release mutations use the GitHub REST API. A 5xx/timeout is reconciled
  // by reading the tag/assets before another attempt; no shell command is involved.
  existingRelease = await updateReleaseMetadata(c, tag, existingRelease.id, version, isPrerelease, releaseNotes, source.sha256);
  const setupVerified = await ensureReleaseAssetUploaded(c, tag, setupPath, setupName, setupStat.size, setupSha256, 'NSIS Setup dosyası');
  const blockmapVerified = await ensureReleaseAssetUploaded(c, tag, blockmapPath, blockmapName, blockmapStat.size, blockmapSha256, 'diferansiyel Blockmap dosyası');
  const releaseDate=new Date().toISOString();
  const setupUrl=`https://github.com/${c.owner}/${c.repo}/releases/download/${tag}/${encodeURIComponent(setupName)}`;
  const blockmapUrl = `${setupUrl}.blockmap`;
  const updaterYaml=buildGenericUpdateYaml(version,setupUrl,setupName,setupStat.size,setupSha512,releaseDate);
  const updaterManifestPath=isPrerelease?'updates/v2/autoupdate/beta.yml':'updates/v2/autoupdate/latest.yml';
  const updaterWrite=await writeRepoText(c,updaterManifestPath,updaterYaml,`Lamanor Launcher ${version} ${channel} electron-updater metadata`);
  const updaterPublic=await verifyPublicText(c,updaterManifestPath,[`version: ${quoteYaml(version)}`,setupUrl,setupSha512]);
  let betaUpdaterWrite=null,betaUpdaterPublic=null;

  // This v2 policy is isolated from frozen legacy app.asar manifests.
  // Old clients never consume these v2 fields; new clients install the full NSIS package.
  const manifest={
    schemaVersion:2,product:'Lamanor Launcher',channel,channelState:'published',baselineVersion:historyPolicy.baselineVersion,version,tag,mandatory,announcementLabel,
    // The common integrity fields describe the only downloadable payload: the full NSIS installer.
    installerName:setupName,installerUrl:setupUrl,installerSha256:setupSha256,installerSha512:setupSha512,installerSize:setupStat.size,
    blockmapName,blockmapUrl,blockmapSha256,blockmapSize:blockmapStat.size,
    sha256:setupSha256,size:setupStat.size,
    updaterMetadataPath:updaterManifestPath,updaterMetadataSha:updaterWrite.contentSha,
    publishedAt:releaseDate,releaseNotes,sourceFingerprint:source.sha256,sourceFileCount:source.fileCount,sourceCommit:remoteSource.commitSha,sourceTree:remoteSource.treeSha,
    buildId:`${version}-${Date.now()}`,installerReleaseUrl:setupVerified.url
  };
  let manifestWrite;
  try{manifestWrite=await writeRepoJson(c,manifestPath,manifest,`Lamanor Launcher ${version} ${channel} güncelleme manifesti`,current.sha);}
  catch(writeError){
    const persisted=await readRepoJson(c,manifestPath).catch(()=>({data:null,sha:null}));
    if(persisted.data?.schemaVersion===2&&persisted.data?.version===version&&String(persisted.data?.installerSha256||'').toLowerCase()===setupSha256.toLowerCase())manifestWrite={commit:null,contentSha:persisted.sha};
    else throw writeError;
  }
  const publishedReleaseState={version,channel,tag,setupName,setupSize:setupStat.size,setupSha256,setupSha512,blockmapName,blockmapSize:blockmapStat.size,blockmapSha256,blockmapUrl,blockmapReleaseUrl:blockmapVerified.url,sha256:setupSha256,size:setupStat.size,manifestPath,mandatory,announcementLabel,manifestCommit:manifestWrite.commit,manifestSha:manifestWrite.contentSha,sourceFingerprint:source.sha256,sourceFileCount:source.fileCount,sourceCommit:remoteSource.commitSha,sourceTree:remoteSource.treeSha,installerReleaseUrl:setupVerified.url,updaterMetadataPath:updaterManifestPath,updaterMetadataHost:updaterPublic.host,manifestVerified:false,updaterMetadataVerified:true,blockmapVerified:true};
  let publicVerify;
  try{publicVerify=await verifyPublicJson(c,manifestPath,{version,sha256:setupSha256,blockmapSha256,blockmapName});}
  catch(publicError){publicError.publishedRelease={...publishedReleaseState,publicManifestWarning:publicError.message};throw publicError;}
  publishedReleaseState.publicManifestHost=publicVerify.host;
  publishedReleaseState.manifestVerified=true;

  let betaSyncWarning=null;
  let betaSyncPreservedVersion=null;
  if(!isPrerelease){
    try{
      const [betaCurrent,betaYamlCurrent]=await Promise.all([
        readRepoJson(c,'updates/v2/latest-beta.json'),
        readRepoText(c,'updates/v2/autoupdate/beta.yml')
      ]);
      const yamlVersionMatch=String(betaYamlCurrent.text||'').match(/^version:\s*["']?([^"'\s]+)["']?/m);
      const betaVersions=[String(betaCurrent.data?.version||''),String(yamlVersionMatch?.[1]||'')].filter(isValidSemVer);
      const highestBeta=betaVersions.reduce((highest,value)=>!highest||compareVersions(value,highest)>0?value:highest,'');
      if(highestBeta && compareVersions(highestBeta,version)>0){
        betaSyncPreservedVersion=highestBeta;
        betaSyncWarning=`Daha yeni Beta ${highestBeta} bulunduğu için Beta kanalı korundu; Kararlı ${version} yayını Beta akışını geriye çekmedi.`;
      }else{
        betaUpdaterWrite=await writeRepoText(c,'updates/v2/autoupdate/beta.yml',updaterYaml,`Lamanor Launcher ${version} stable sürümünü beta kanalına taşı`);
        betaUpdaterPublic=await verifyPublicText(c,'updates/v2/autoupdate/beta.yml',[`version: ${quoteYaml(version)}`,setupUrl,setupSha512]);
        await writeRepoJson(c,'updates/v2/latest-beta.json',{...manifest,channel:'beta'},`Lamanor Launcher ${version} kararlı sürümü beta kanalına taşı`,betaCurrent.sha);
        await verifyPublicJson(c,'updates/v2/latest-beta.json',{version,sha256:setupSha256});
      }
    }catch(error){betaSyncWarning=`Kararlı manifest doğrulandı; Beta kanalı eşitlenemedi: ${error.message}`;}
  }
  return {...publishedReleaseState,betaSyncWarning,betaSyncPreservedVersion,betaUpdaterWrite:betaUpdaterWrite?.commit||null,betaUpdaterHost:betaUpdaterPublic?.host||null};
}
async function verifyExistingReleaseForNews(version){
  const parsed=require('./src/semver').parseSemVer(version);
  const tag=`v${version}`;
  const release=await getReleaseByTag(tag);
  if(!release||release.isDraft)throw new Error(`Düzenlenen duyurunun ${tag} GitHub Release kaydı yok veya taslak.`);
  if(Boolean(release.isPrerelease)!==Boolean(parsed.prerelease.length))throw new Error(`${tag} Release türü (Beta/Kararlı) SemVer ile uyuşmuyor.`);
  const names=new Set((release.assets||[]).map(asset=>String(asset.name||'')));
  if(!names.has(`Lamanor-Launcher-${version}-Setup.exe`))
    throw new Error(`${tag} Release içinde Lamanor Launcher uygulama paketi bulunamadı. Duyuru yayınlanmadı.`);
  return {version,tag,channel:parsed.prerelease.length?'beta':'stable',alreadyPublished:true,releaseUrl:release.url||null};
}

async function publishNews(item) {
  const c=loadConfig();
  // News-only edits also refresh the local packaged config for the next installer/build.
  await syncPackagedRemoteConfig();
  if(!item||typeof item!=='object'||typeof item.title!=='string'||item.title.trim().length<5)throw new Error('Yenilik başlığı geçersiz.');
  const {data:existing,sha}=await readRepoJson(c,c.newsPath);
  const current=existing||{schemaVersion:1,updatedAt:null,items:[]};if(!Array.isArray(current.items))current.items=[];
  const id=item.id||`lm-news-${Date.now()}`;const clean={...item,id,publishedAt:new Date().toISOString()};
  const index=current.items.findIndex(x=>x.id===id);if(index>=0)current.items[index]=clean;else current.items.unshift(clean);
  current.items=current.items.slice(0,200);current.schemaVersion=1;current.updatedAt=new Date().toISOString();
  if(Buffer.byteLength(JSON.stringify(current),'utf8')>900*1024)throw new Error('Yenilik arşivi 900 KB sınırını aşıyor. Banner için HTTPS görsel bağlantısı kullanın.');
  await writeRepoJson(c,c.newsPath,current,`Yenilik yayınla: ${String(clean.title).slice(0,70)}`,sha);
  const publicVerify=await verifyPublicJson(c,c.newsPath,{updatedAt:current.updatedAt});
  return {ok:true,id,count:current.items.length,repository:`${c.owner}/${c.repo}`,path:c.newsPath,publicHost:publicVerify.host};
}
async function getNews(){const c=loadConfig();const {data}=await readRepoJson(c,c.newsPath);return {ok:true,items:Array.isArray(data?.items)?data.items:[]};}
async function deleteNews(id){if(typeof id!=='string'||!/^lm-news-[A-Za-z0-9_-]+$/.test(id))throw new Error('Geçersiz yenilik kimliği.');const c=loadConfig();const {data,sha}=await readRepoJson(c,c.newsPath);if(!data)throw new Error('Yenilik arşivi bulunamadı.');data.items=(Array.isArray(data.items)?data.items:[]).filter(x=>x.id!==id);data.updatedAt=new Date().toISOString();await writeRepoJson(c,c.newsPath,data,`Yenilik sil: ${id}`,sha);return {ok:true};}
const server=http.createServer(async(req,res)=>{
 try{
  const host=String(req.headers.host||'').toLowerCase();if(host!==`127.0.0.1:${PORT}`&&host!==`localhost:${PORT}`)return send(res,403,{ok:false,error:'Yalnızca yerel yayın paneli erişebilir.'});
  const origin=req.headers.origin;if(origin&&origin!==`http://127.0.0.1:${PORT}`&&origin!==`http://localhost:${PORT}`)return send(res,403,{ok:false,error:'İstek kaynağı reddedildi.'});
  const u=new URL(req.url,'http://127.0.0.1:'+PORT);
  if(req.method==='GET'&&u.pathname==='/api/health')return send(res,200,{ok:true,service:'Lamanor Release Studio',pid:process.pid,root:ROOT});
  if(req.method==='GET'&&u.pathname==='/api/config'){
    const c=loadConfig();const pkg=JSON.parse(fs.readFileSync(path.join(ROOT,'package.json'),'utf8'));
    const [stable,beta,news,remotePackage]=await Promise.all([
      readRepoJson(c,c.manifestPath).catch(e=>({data:null,error:e.message})),
      readRepoJson(c,'updates/v2/latest-beta.json').catch(e=>({data:null,error:e.message})),
      readRepoJson(c,c.newsPath).catch(e=>({data:null,error:e.message})),
      readRepoJson(c,'package.json').catch(e=>({data:null,error:e.message}))
    ]);
    return send(res,200,{
      repository:`${c.owner}/${c.repo}`,branch:c.branch,newsPath:c.newsPath,manifestPath:c.manifestPath,betaManifestPath:'updates/v2/latest-beta.json',localVersion:pkg.version,
      remoteStatus:{
        sourceVersion:remotePackage.data?.version||null,sourceError:remotePackage.error||null,
        sourceMatchesLocal:String(remotePackage.data?.version||'')===String(pkg.version||''),
        stableVersion:stable.data?.version||null,stableState:stable.data?.channelState||'published',stableError:stable.error||null,
        betaVersion:beta.data?.version||null,betaState:beta.data?.channelState||'published',betaError:beta.error||null,
        newsCount:Array.isArray(news.data?.items)?news.data.items.length:null,newsUpdatedAt:news.data?.updatedAt||null,newsLatestTitle:news.data?.items?.[0]?.title||null,newsError:news.error||null
      },
      versionComparison:(()=>{
        const localVersion=String(pkg.version||'');
        const channel=localVersion.includes('-')?'beta':'stable';
        const remoteVersion=channel==='beta'?(beta.data?.version||null):(stable.data?.version||null);
        if(!isValidSemVer(localVersion)||!remoteVersion||!isValidSemVer(remoteVersion))return {channel,localVersion,remoteVersion,relation:'unknown'};
        const order=compareVersions(remoteVersion,localVersion);
        return {channel,localVersion,remoteVersion,relation:order===0?'equal':(order>0?'remote-newer':'local-newer')};
      })(),
      publishMode:'Yeni duyuru = SemVer yüksek-su-seviyesi (Release + tag) ve GitHub main kaynak ağacı doğrulaması -> tam NSIS Setup.exe -> GitHub Release -> v2 latest.yml/beta.yml -> v2 stable/beta politika manifesti -> news.json; her katman herkese açık kaynaktan doğrulanır. Eski app.asar feed yolları değişmeden bırakılır. Sunucu Sürümü yalnızca news.json yayınlar. Daha yeni Beta kanalı stable yayınla ezilmez.'
    });
  }
  if(req.method==='GET'&&u.pathname==='/api/news')return send(res,200,await getNews());
  if(req.method==='POST'&&u.pathname==='/api/news/delete'){const body=await readBody(req);return send(res,200,await deleteNews(body.id));}
  if(req.method==='POST'&&u.pathname==='/api/news/publish'){
    const body=await readBody(req);
    const {__releaseVersion,__retryNewsOnly,...newsPayload}=body;
    const c=loadConfig();
    const existingFeed=await readRepoJson(c,c.newsPath);
    const existingItems=Array.isArray(existingFeed.data?.items)?existingFeed.data.items:[];
    const isEditingExisting=!!newsPayload.id&&existingItems.some(x=>x&&x.id===newsPayload.id);
    let release=null;
    const isServerOnly = newsPayload.channel === 'Sunucu Sürümü';
    if(__retryNewsOnly){
      const requested=String(__releaseVersion||newsPayload.version||'').trim();
      if(!isValidSemVer(requested))throw new Error('Duyuru kurtarma/düzenleme sürümü geçersiz.');
      if(isEditingExisting){
        // Historical news edits must never rebuild the same SemVer release.
        release=await verifyExistingReleaseForNews(requested);
        newsPayload.updateChannel=release.channel;
      }else{
        const pathForVersion=requested.split('+')[0].includes('-')?'updates/v2/latest-beta.json':c.manifestPath;
        const currentManifest=await readRepoJson(c,pathForVersion);
        if(String(currentManifest.data?.version||'')!==requested)throw new Error(`Yalnızca duyuru kurtarma seçildi ancak ${pathForVersion} sürümü ${requested} değil. Uygulama paketi/manifest doğrulanmadan haber tek başına yayınlanamaz.`);
        if(!/^[a-f0-9]{64}$/i.test(String(currentManifest.data?.sha256||'')))throw new Error('Duyuru kurtarma sırasında manifest SHA-256 bilgisi bulunamadı.');
        const publicStatus=await verifyPublicJson(c,pathForVersion,{version:requested,sha256:currentManifest.data.sha256});
        release={version:requested,channel:pathForVersion==='updates/v2/latest-beta.json'?'beta':'stable',manifestPath:pathForVersion,alreadyPublished:true,publicManifestHost:publicStatus.host,manifestVerified:true};
        newsPayload.updateChannel=release.channel;
      }
      newsPayload.version=requested;
    }else if(isServerOnly){
      // Sunucu duyuruları bilinçli olarak launcher paketi üretmez.
      newsPayload.updateChannel='server';
      newsPayload.releaseMode='server-only';
    }else{
      // If the browser was refreshed after the binary/manifest succeeded but before
      // news.json did, infer the already-published state from the authoritative
      // channel pointer. This makes the recovery path survive a lost UI session.
      const requested=String(__releaseVersion||newsPayload.version||'').trim();
      const channelPath=requested.includes('-')?'updates/v2/latest-beta.json':c.manifestPath;
      const publishedPointer=isValidSemVer(requested)?await readRepoJson(c,channelPath):{data:null,sha:null};
      if(String(publishedPointer.data?.version||'')===requested && /^[a-f0-9]{64}$/i.test(String(publishedPointer.data?.sha256||''))){
        const publicStatus=await verifyPublicJson(c,channelPath,{version:requested,sha256:publishedPointer.data.sha256});
        release={version:requested,channel:channelPath==='updates/v2/latest-beta.json'?'beta':'stable',manifestPath:channelPath,alreadyPublished:true,publicManifestHost:publicStatus.host,manifestVerified:true};
        newsPayload.version=requested;
        newsPayload.updateChannel=release.channel;
      }else{
      // First-time release: build the app, publish both compatible payloads, then
      // publish the pointer(s) and finally news.json.
      try {
        release=await publishAppUpdate(__releaseVersion||newsPayload.version,newsPayload);
      } catch (publishError) {
        if (publishError.publishedRelease) {
          return send(res,200,{ok:true,partial:true,release:publishError.publishedRelease,news:null,newsError:publishError.message,mode:'app-update-published-manifest-pending-public-verification'});
        }
        throw publishError;
      }
      newsPayload.version=release.version;
      newsPayload.updateChannel=release.channel;
      }
    }
    let news;
    try { news=await publishNews(newsPayload); }
    catch (newsError) {
      if (release) return send(res,200,{ok:true,partial:true,release,news:null,newsError:newsError.message,mode:'app-update-published-news-pending'});
      throw newsError;
    }
    return send(res,200,{ok:true,release,news,mode:release?'app-update-and-news':(isEditingExisting?'news-edit-only':(isServerOnly?'server-news-only':'news-retry-only'))});
  }
  if(req.method==='GET'&&u.pathname==='/')return send(res,200,fs.readFileSync(STUDIO),'text/html; charset=utf-8');
  return send(res,404,{ok:false,error:'Bulunamadı'});
 }catch(e){return send(res,400,{ok:false,error:e.message||'Beklenmeyen hata'});}
});
server.on('error',err=>{console.error(`[Lamanor Release Studio] Sunucu başlatılamadı: ${err.message}`);process.exitCode=1;});
server.listen(PORT,'127.0.0.1',()=>console.log(`Lamanor Release Studio: http://127.0.0.1:${PORT}`));
