'use strict';
// Build the Android help from the same topics, substituting touch and SAF instructions.
module.exports=function adaptHelp(source){
  const marker="const page=document.createElement('dialog');";
  if(!source.includes(marker))throw Error('帮助页面已变化，请核对手机端帮助。');
  function phone(t){
    t.start.steps[0]=['在手机上开始','首次打开即可新建团队。点左上角菜单切换模块，在「数据目录」中还可新建独立目录，或从备份导入。'];
    t.skills.steps[2]=['添加资料','打开技能详情，点「添加」新建文档或从系统文件选择器导入。每个文件对应一张末级文档卡。'];
    t.skills.steps[3]=['阅读与修订','点文档卡阅读，也可以导出原文件。UTF-8 的 Markdown 和 TXT 在 2 MiB 以内可直接编辑，其他格式可用「替换文件」更新。'];
    t.tasks.steps[3][1]=t.tasks.steps[3][1].replace('右键','长按');
    t.people.steps[0]=['补充资料','在「成员信息管理」点「＋ 列」添加字段。点单元格编辑，点表头排序，长按表头可移动、隐藏或恢复栏目。'];
    t.data.title='怎样迁移到其他设备？';
    t.data.lead='多设备之间可按团队同步，也可以将所有团队一次性备份。';
    t.data.steps[0]=['导出与导入','在「数据目录」点「导出备份」。换设备后，点「管理数据目录」导入 SQLite 文件。导入会新建副本。请妥善保存含有所有团队和原件的备份。'];
    t.data.steps[3]=['升级应用','点应用名称旁的版本号检查更新。下载 Android APK，使用原签名的新版覆盖安装。卸载前请先备份。'];
    t.tips.tags+=' 手势 长按 双指 触屏 菜单';
    t.tips.lead='左上角打开导航。单指拖动空白处平移画布，双指缩放，点「复位」找回所有卡片。';
    t.tips.steps[0][1]=t.tips.steps[0][1].replace('在右栏','');
    t.tips.steps[1]=['选择、移动与复制','长按卡片可多选、复制或剪切。长按目标卡片或画布空白处粘贴。长按连线可删除。'];
    t.tips.steps[2]=['回到工作区','顶部「更多」收纳其他画布工具。系统返回键可关掉菜单、导航和预览。'];
    t.tips.tip='旋转手机横屏，方便同时查看多张卡片。';
  }
  return source.replace(marker,'('+phone.toString()+')(topics);\n  '+marker);
};
