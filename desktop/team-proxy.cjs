'use strict';

// Keep the proxy endpoint separate from Git credentials. An explicit port is
// required even for the default HTTP/HTTPS ports, which URL normally omits.
function proxyEndpoint(value){
  const invalid=()=>Error('请输入代理主机和端口，例如 http://127.0.0.1:7890。支持 HTTP、HTTPS、SOCKS5 和 SOCKS5H，请勿包含账号、密码或路径。');
  if(typeof value!=='string'||value.length>1024||/[\x00-\x1f\x7f]/.test(value))throw invalid();
  const parts=/^(?:(https?|socks5h?):\/\/)?(\[[a-f0-9:.]+\]|[^\s:/\\@?#%\[\];,]+):([0-9]{1,5})\/?$/i.exec(value.trim());
  if(!parts||Number(parts[3])<1||Number(parts[3])>65535)throw invalid();
  let host;
  try{host=new URL('http://'+parts[2]).hostname}catch{throw invalid()}
  if(!host||host==='.'||host.includes('..'))throw invalid();
  return (parts[1]||'http').toLowerCase()+'://'+host+':'+Number(parts[3]);
}
function proxySettings({url,proxyMode='system',proxyUrl}){
  if(!url.startsWith('https:'))return {proxyMode:'direct',proxyUrl:''};
  if(!['direct','system','manual'].includes(proxyMode))throw Error('请选择有效的代理方式。');
  return {proxyMode,proxyUrl:proxyMode==='manual'?proxyEndpoint(proxyUrl):''};
}

// Chromium returns a PAC-style route list. Use its first choice for the
// entire operation, including push. Never retry a failed proxy directly.
async function systemProxy(url,resolveProxy,signal){
  const invalid=()=>Error('无法获取可用的系统代理，请检查系统设置，或改为手动代理。');
  let timer,abort,route;
  try{
    route=await Promise.race([
      resolveProxy(url),
      new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(invalid()),10000);
        abort=()=>reject(invalid());
        signal?.addEventListener('abort',abort,{once:true});
        if(signal?.aborted)abort();
      })
    ]);
  }catch{
    if(signal?.aborted)throw Error('连接已取消。');
    throw invalid();
  }finally{
    clearTimeout(timer);
    if(abort)signal?.removeEventListener('abort',abort);
  }
  const first=typeof route==='string'?route.split(';',1)[0].trim():'';
  if(/^DIRECT$/i.test(first))return '';
  const parts=/^(PROXY|HTTP|HTTPS|SOCKS5)\s+(\S+)$/i.exec(first);
  if(!parts)throw invalid();
  const scheme={PROXY:'http',HTTP:'http',HTTPS:'https',SOCKS5:'socks5h'}[parts[1].toUpperCase()];
  try{return proxyEndpoint(scheme+'://'+parts[2])}catch{throw invalid()}
}
module.exports={proxySettings,systemProxy};
