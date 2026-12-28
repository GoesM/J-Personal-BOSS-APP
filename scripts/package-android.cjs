'use strict';
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {zipSync,unzipSync}=require('fflate');
const root=path.resolve(__dirname,'..');
const android=path.join(root,'android');
const {version,productName}=require('../package.json');
const suffix=process.platform==='win32'?'.exe':'';
const javaHome=[process.env.JAVA_HOME,'E:/AndroidStudio/jbr','E:/Android Studio/jbr',
  'C:/Program Files/Android/Android Studio/jbr'].find(dir=>dir&&fs.existsSync(path.join(dir,'bin','javac'+suffix)));
const sdk=[process.env.ANDROID_HOME,process.env.ANDROID_SDK_ROOT,
  path.join(os.homedir(),'AppData/Local/Android/Sdk'),path.join(os.homedir(),'Android/Sdk'),'E:/AndroidSdk']
  .find(dir=>dir&&fs.existsSync(path.join(dir,'build-tools')));
const pinFile=path.join(android,'release-cert.sha256');
const keyDir=path.resolve(process.env.JBOSS_ANDROID_KEY_HOME||path.join(os.homedir(),'.j-personal-boss-app/android'));
const keyStore=path.join(keyDir,'release.p12');
const passwordFile=path.join(keyDir,'password.txt');
const prefix='J-Personal-BOSS-APP-';
const options={cwd:root,windowsHide:true,stdio:['ignore','pipe','inherit']};
function jdk(exe,args){
  if(!javaHome)throw Error('请设置 JAVA_HOME，指向 JDK 17 或以上版本。');
  return execFileSync(path.join(javaHome,'bin',exe+suffix),args,options);
}
function versionCode(name){
  if(!/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})$/.test(name))throw Error('Android 版本号应为 X.Y.Z，Y 和 Z 最大为 999。');
  const [a,b,c]=name.split('.').map(Number);
  const code=a*1000000+b*1000+c;
  if(!Number.isInteger(code)||code<1||code>2100000000)throw Error('Android versionCode 超出范围。');
  return code;
}
function checkSigning(init){
  const rel=path.relative(root,keyDir);
  if(!rel||(!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel)))throw Error('Android 签名目录必须位于仓库外。');
  const flags=['-keystore',keyStore,'-storetype','PKCS12','-alias','boss','-storepass:file',passwordFile];
  if(init){
    if([pinFile,keyStore,passwordFile].some(file=>fs.existsSync(file)))
      throw Error('已经存在 Android 签名记录。禁止重新生成，请恢复原签名目录。');
    fs.mkdirSync(keyDir,{recursive:true,mode:0o700});
    fs.writeFileSync(passwordFile,crypto.randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});
    jdk('keytool',['-genkeypair',...flags,'-keyalg','RSA','-keysize','3072','-validity','15000','-dname','CN=J Personal BOSS APP']);
    fs.chmodSync(keyStore,0o600);
  }
  if(!fs.existsSync(keyStore)||!fs.existsSync(passwordFile))
    throw Error('缺少J人-团队APP原有的 Android 签名，请恢复专用签名目录或设置 JBOSS_ANDROID_KEY_HOME。');
  const cert=jdk('keytool',['-exportcert',...flags]);
  const digest=crypto.createHash('sha256').update(cert).digest('hex');
  if(init)fs.writeFileSync(pinFile,digest+'\n',{flag:'wx'});
  if(!fs.existsSync(pinFile)||fs.readFileSync(pinFile,'utf8').trim()!==digest)
    throw Error('J人-团队APP Android 签名与项目记录不符。请恢复正确的专用签名。');
  return digest;
}
function walk(dir){
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    if(entry.isSymbolicLink())throw Error('构建输入不能包含符号链接。');
    const item=path.join(dir,entry.name);
    return entry.isDirectory()?walk(item):[item];
  });
}
function resources(build,test){
  const res=path.join(build,'res'),mipmap=path.join(res,'mipmap-nodpi');
  for(const file of walk(path.join(android,'res'))){
    const target=path.join(build,path.relative(android,file));
    fs.mkdirSync(path.dirname(target),{recursive:true});
    fs.copyFileSync(file,target);
  }
  fs.mkdirSync(mipmap,{recursive:true});
  const folder=path.join(root,'src/team-icons');
  const ids=fs.readdirSync(folder).filter(file=>/^[EI][NS][FT][JP]\.png$/.test(file)).map(file=>file.slice(0,4)).sort();
  if(ids.length!==16)throw Error('Android 桌面图标需包含 16 个 MBTI 形象。');
  const aliases=ids.map(id=>{
    const icon='icon_'+id.toLowerCase();
    fs.copyFileSync(path.join(folder,id+'.png'),path.join(mipmap,icon+'.png'));
    return '<activity-alias android:name=".Icon'+id+'" android:targetActivity=".MainActivity" android:icon="@mipmap/'+icon+
      '" android:enabled="'+(id==='INFJ')+'" android:exported="true"><intent-filter>'+
      '<action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/>'+
      '</intent-filter></activity-alias>';
  });
  fs.writeFileSync(path.join(res,'values/icons.xml'),'<resources><string-array name="icon_ids">'+
    ids.map(id=>'<item>'+id+'</item>').join('')+'</string-array></resources>');
  const template=fs.readFileSync(path.join(android,'AndroidManifest.xml'),'utf8');
  if(!template.includes('<!-- LAUNCHER_ALIASES -->'))throw Error('Android 清单没有启动器别名。');
  const manifest=template.replace('<!-- LAUNCHER_ALIASES -->',aliases.join('\n'))
    .replace('android:debuggable="false"','android:debuggable="'+test+'"');
  fs.writeFileSync(path.join(build,'AndroidManifest.xml'),manifest);
}

function sdkTools(){
  if(!sdk)throw Error('请设置 ANDROID_HOME 或 ANDROID_SDK_ROOT。');
  const dir=path.join(sdk,'build-tools','36.1.0');
  const jar=['android-36.1','android-36'].map(v=>path.join(sdk,'platforms',v,'android.jar')).find(f=>fs.existsSync(f));
  if(!jar||!fs.existsSync(dir))throw Error('请安装 Android SDK Platform 36 和 Android Build Tools 36.1.0。');
  const tool=(exe,args)=>execFileSync(path.join(dir,exe+suffix),args,options);
  const signer=args=>jdk('java',['-jar',path.join(dir,'lib/apksigner.jar'),...args]);
  return {dir,jar,tool,signer};
}
// Bind the APK to the host code, web UI, service modules and locked dependencies.
function sourceDigest(){
  const hash=crypto.createHash('sha256');
  const files=['android','desktop','src'].flatMap(dir=>walk(path.join(root,dir)))
    .concat(['package.json','package-lock.json','docs/用户指南.html','scripts/package-android.cjs'].map(n=>path.join(root,n)));
  for(const file of files.sort()){
    const bytes=fs.readFileSync(file);
    hash.update(path.relative(root,file).split(path.sep).join('/')+'\0'+bytes.length+'\0').update(bytes);
  }
  return hash.digest('hex');
}
function verify(file,test=false){
  const {tool,signer}=sdkTools();
  const report=signer(['verify','--print-certs',file]).toString();
  const digest=fs.readFileSync(pinFile,'utf8').trim();
  if(!/^[a-f0-9]{64}$/.test(digest)||!report.includes('Signer #1 certificate SHA-256 digest: '+digest)||
    report.includes('Signer #2'))throw Error('APK 证书校验失败。');
  const pkg=tool('aapt2',['dump','badging',file]).toString();
  const manifest=tool('aapt2',['dump','xmltree',file,'--file','AndroidManifest.xml']).toString();
  const aliases=manifest.split('E: activity-alias ').slice(1);
  const enabled=aliases.filter(block=>/:enabled\(0x[0-9a-f]+\)=true/.test(block));
  if(!pkg.includes("package: name='cn.goesm.jboss' versionCode='"+versionCode(version)+"' versionName='"+version+"'")||
    !pkg.includes("application-label:'"+productName+"'")||!pkg.includes("minSdkVersion:'30'")||aliases.length!==16||enabled.length!==1||
    !enabled[0].includes('".IconINFJ"')||!enabled[0].includes('android.intent.category.LAUNCHER')||
    pkg.includes('application-debuggable')!==test)throw Error('APK 版本、调试标志或启动入口不正确。');
  const files=unzipSync(fs.readFileSync(file));
  if(Buffer.from(files['assets/sources.sha256']||[]).toString()!==sourceDigest())throw Error('APK 对应的源码已变动，请重新构建');
  for(const name of ['classes.dex','assets/src/index.html','assets/src/workspace.js','assets/src/mobile.css',
      'assets/src/mobile.js','assets/src/team-icons/INFJ.png']){
    if(!files[name]?.length)throw Error('APK 缺少 '+name);
  }
  if(Object.keys(files).some(name=>/\.(?:p12|jks|key|keystore|pem|sqlite|sqlite3|db|env)$|(?:^|\/)password\.txt$/i.test(name)))
    throw Error('APK 存在不应包含的文件。');
  console.log('Verified Android '+version+' ('+versionCode(version)+') '+(test?'test':'release')+' certificate SHA-256 '+digest);
}

function buildAndroid(test){
  const {dir,jar,tool,signer}=sdkTools();
  const output=path.join(root,test?'env/android-test.apk':'release/'+prefix+version+'-android.apk');
  if(!test&&fs.existsSync(output))throw Error('该版本 Android 发行物已存在，请使用新版本号或先移出旧包。');
  checkSigning(false);
  const build=fs.mkdtempSync(path.join(os.tmpdir(),'boss-apk-'));
  const at=filename=>path.join(build,filename);
  try{
    fs.mkdirSync(at('assets'));
    require('../android/assets.cjs')(at('assets'));
    fs.writeFileSync(at('assets/sources.sha256'),sourceDigest());
    resources(build,test);
    tool('aapt2',['compile','--dir',at('res'),'-o',at('resources.zip')]);
    tool('aapt2',['link',at('resources.zip'),'-o',at('base.apk'),'-I',jar,'--manifest',at('AndroidManifest.xml'),
      '--version-code',String(versionCode(version)),'--version-name',version]);
    fs.mkdirSync(at('classes'));
    jdk('javac',['-encoding','UTF-8','-source','8','-target','8','-classpath',jar,'-d',at('classes'),
      ...walk(path.join(android,'src')).filter(f=>f.endsWith('.java'))]);
    jdk('java',['-cp',path.join(dir,'lib/d8.jar'),'com.android.tools.r8.D8','--lib',jar,'--min-api','30',
      '--output',build,...walk(at('classes')).filter(f=>f.endsWith('.class'))]);
    // Always write ZIP entries with slash separators, including when building on Windows.
    const contents=unzipSync(fs.readFileSync(at('base.apk')));
    contents['resources.arsc']=[contents['resources.arsc'],{level:0}];
    contents['classes.dex']=fs.readFileSync(at('classes.dex'));
    for(const file of walk(at('assets'))){
      contents[path.relative(build,file).split(path.sep).join('/')]=fs.readFileSync(file);
    }
    fs.writeFileSync(at('unsigned.apk'),zipSync(contents));
    tool('zipalign',['-f','4',at('unsigned.apk'),at('aligned.apk')]);
    signer(['sign','--ks',keyStore,'--ks-key-alias','boss','--ks-pass','file:'+passwordFile,
      '--out',at('signed.apk'),at('aligned.apk')]);
    verify(at('signed.apk'),test);
    fs.mkdirSync(path.dirname(output),{recursive:true});
    fs.copyFileSync(at('signed.apk'),output,test?0:fs.constants.COPYFILE_EXCL);
    console.log(output);
  }finally{fs.rmSync(build,{recursive:true,force:true,maxRetries:4})}
}
if(require.main===module){
  const flags=process.argv.slice(2);
  if(!flags.length)buildAndroid(false);
  else if(flags.length===1&&flags[0]==='--test')buildAndroid(true);
  else if(flags.length===1&&flags[0]==='--init-signing')console.log('Android certificate SHA-256: '+checkSigning(true));
  else if(flags.length===1&&flags[0]==='--verify')verify(path.join(root,'release/'+prefix+version+'-android.apk'));
  else throw Error('用法：node scripts/package-android.cjs [--test|--verify|--init-signing]');
}
module.exports={versionCode,verify};
