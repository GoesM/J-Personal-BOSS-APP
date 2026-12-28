'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {syncIcons,directory}=require('../desktop/appearance.cjs');
const script=path.resolve(__dirname,'../scripts/update-release-shortcut.ps1');
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'team-links-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const release=path.join(root,'团队APP','release'),desktop=path.join(root,'Desktop');
  const exe=path.join(release,'windows-1.4.5','J人-团队APP.exe');
  fs.mkdirSync(path.dirname(exe),{recursive:true});
  fs.mkdirSync(desktop);
  return {root,release,desktop,exe};
}
test('更换形象只更新本项目的现名及历史快捷方式，跳过其他副本',t=>{
  const {root,release,desktop,exe}=fixture(t);
  const links=new Map(),updated=[];
  function add(folder,name,target){
    const file=path.join(folder,name+'.lnk');
    fs.writeFileSync(file,'');
    links.set(file,{target});
    return file;
  }
  const old=path.join(root,'小老板APP','release');
  const previous=path.join(old,'windows-1.4.4','小老板APP.exe');
  const current=add(release,'J人-团队APP',exe);
  const legacy=add(release,'小老板APP',previous);
  const renamed=add(desktop,'J人-老板APP',path.join(old,'小老板APP.lnk'));
  const custom=add(desktop,'我的入口',path.join(release,'windows-1.4.4','小老板APP.exe'));
  const original=add(desktop,'早期入口',path.join(root,'团队leader程序','release','windows-1.0.0','J人团队Leader.exe'));
  add(desktop,'J人-团队APP',path.join(root,'其他项目','windows-1.4.5','J人-团队APP.exe'));
  add(desktop,'其他软件',path.join(release,'windows-1.4.5','其他软件.exe'));
  const unrelated=add(release,'J人团队Leader',path.join(root,'J人团队Leader.exe'));
  add(desktop,'同名应用',unrelated);
  const indirect=add(desktop,'发行入口',current);
  const profile=path.join(root,'profile');
  const shell={
    readShortcutLink:file=>links.get(file),
    writeShortcutLink(file,operation,props){
      updated.push(file);
      assert.equal(operation,'update');
      assert.deepEqual(props,{icon:path.join(profile,'team-icons','ENFP.ico'),iconIndex:0});
      return true;
    }
  };
  const run=()=>syncIcons(shell,{desktops:[desktop],release,exe,profile},'ENFP');
  assert.equal(run(),0);
  assert.deepEqual(updated.sort(),[current,legacy,renamed,custom,original,indirect].sort());
  updated.length=0;
  fs.mkdirSync(old,{recursive:true});
  assert.equal(run(),0);
  assert.deepEqual(updated.sort(),[current,custom,original,indirect].sort());
});

test('打包脚本在隔离目录迁移快捷方式，重跑保留形象，同名冲突时不覆盖', {skip:process.platform!=='win32'},t=>{
  const {root,desktop,exe}=fixture(t);
  assert.equal(fs.readFileSync(script).subarray(0,3).toString('hex'),'efbbbf');
  fs.writeFileSync(exe,'');
  const icons=path.join(path.dirname(exe),'resources/app/src/team-icons');
  fs.mkdirSync(icons,{recursive:true});
  for(const id of ['ENFP','INTJ'])fs.copyFileSync(path.join(directory,id+'.ico'),path.join(icons,id+'.ico'));
  const check=String.raw`
$ErrorActionPreference = 'Stop'
$exe = $env:TEAM_LINK_EXE
$desktop = $env:TEAM_LINK_DESKTOP
$bin = Split-Path -Parent $exe
$release = Split-Path -Parent $bin
$icon = Join-Path $bin 'resources\app\src\team-icons\ENFP.ico'
$cache = Join-Path $pwd '本机图标'
$cached = Join-Path (Join-Path $cache $env:TEAM_ICON_HASH) 'ENFP.ico'
function Read-TestIcon($path) { return [Convert]::ToBase64String([IO.File]::ReadAllBytes($path)) }
$legacy = Join-Path $release '小老板APP.lnk'
$launcher = Join-Path $release 'J人-团队APP.lnk'
$old = Join-Path $desktop 'J人-老板APP.lnk'
$current = Join-Path $desktop 'J人-团队APP.lnk'
$custom = Join-Path $desktop '工作.lnk'
$oldTarget = Join-Path $pwd '小老板APP\release\windows-1.4.4\小老板APP.exe'
$other = Join-Path $pwd '其他项目\windows-1.4.5\J人-团队APP.exe'
$shell = New-Object -ComObject WScript.Shell
function New-TestLink($file,$target) {
    $link = $shell.CreateShortcut($file)
    $link.TargetPath = $target
    $link.IconLocation = (Join-Path $pwd '旧图标\ENFP.ico') + ',0'
    $link.Save()
}
function Update-TestLinks { & $env:TEAM_LINK_SCRIPT -Executable $exe -Desktops @($desktop) -IconCache $cache }
function Test-Collision($file) {
    New-TestLink $file $other
    try { Update-TestLinks; throw 'Expected conflict' }
    catch { if ($_.Exception.Message -notlike 'Shortcut name already in use:*') { throw } }
    if ($shell.CreateShortcut($file).TargetPath -ne $other -or !(Test-Path -LiteralPath $legacy) -or !(Test-Path -LiteralPath $old)) {
        throw 'Conflict changed an existing shortcut'
    }
    [IO.File]::Delete($file)
}
Update-TestLinks
if ($shell.CreateShortcut($launcher).TargetPath -ne $exe -or (Test-Path -LiteralPath $current)) { throw 'Invalid first install' }
[IO.File]::Delete($launcher)
New-TestLink $legacy $oldTarget
New-TestLink $old (Join-Path $release 'windows-1.4.4\小老板APP.exe')
New-TestLink $custom (Join-Path $pwd '团队leader程序\release\windows-1.0.0\J人团队Leader.exe')
Test-Collision $launcher
Test-Collision $current
Update-TestLinks
New-TestLink $old $oldTarget
Update-TestLinks
Update-TestLinks
if ((Read-TestIcon $cached) -cne (Read-TestIcon $icon)) { throw 'Desktop icon missing' }
$existing = $shell.CreateShortcut($current)
$existing.Description = '保留我的说明'
$existing.Save()
[IO.File]::WriteAllText($cached,'damaged')
& $env:TEAM_LINK_SCRIPT -Executable $exe -Desktops @($desktop) -IconCache $cache -Rebuild
if ($shell.CreateShortcut($current).Description -ne '保留我的说明') { throw 'Lost shortcut details' }
if ((Read-TestIcon $cached) -cne (Read-TestIcon $icon)) { throw 'Icon repair failed' }
foreach ($file in @($launcher,$current,$custom)) {
    $link = $shell.CreateShortcut($file)
    $expectedIcon = if ($file -eq $launcher) { $icon } else { $cached }
    if ($link.TargetPath -ne $exe -or $link.WorkingDirectory -ne $bin -or $link.IconLocation -ne ($expectedIcon + ',0')) {
        throw "Invalid shortcut $file $($link.TargetPath) $($link.WorkingDirectory) $($link.IconLocation)"
    }
}
if ((Test-Path -LiteralPath $legacy) -or (Test-Path -LiteralPath $old)) { throw 'Old shortcuts still exist' }
`;
  const file=path.join(root,'test.ps1');
  fs.writeFileSync(file,'\ufeff'+check);
  const hash=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(icons,'ENFP.ico'))).digest('hex').slice(0,16).toUpperCase();
  execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',file],
    {cwd:root,windowsHide:true,env:{...process.env,TEAM_LINK_EXE:exe,TEAM_LINK_DESKTOP:desktop,TEAM_LINK_SCRIPT:script,TEAM_ICON_HASH:hash}});
});
