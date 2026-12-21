'use strict';
const assert=require('node:assert/strict');
const {nativeImage}=require('electron');

// Exercise the full renderer / IPC / model / review path with a generated tall image.
async function run(evaluate,waitFor){
  const previous=globalThis.fetch,regions=new Set(),budgets=[];
  const recoveredRegions=[];
  let calls=0,notes=0,finals=0,missingTop=false,retrying=false;
  const answer=(value,truncated=false)=>Response.json({
    usage:{prompt_tokens:16,completion_tokens:12,total_tokens:28},
    choices:[{finish_reason:truncated?'length':'stop',message:{
      content:truncated?'{"facts":["截断占位内容':JSON.stringify(value)}}]
  });
  globalThis.fetch=async(url,request)=>{
    assert.equal(url,'https://archive-smoke.invalid/v1/chat/completions');
    calls++;
    const body=JSON.parse(request.body),content=body.messages.at(-1).content;
    const payload=JSON.parse(Array.isArray(content)?content[0].text:content);
    if(payload.filename==='目录说明.txt'){
      notes++;return answer({facts:['清单为年度归档材料'],uncertainties:[]});
    }
    if(payload.filename){
      assert.equal(payload.filename,'年度展览清单.png');
      const img=content.find(p=>p.type==='image_url');
      assert.ok(img);
      if(!payload.imageRegion){budgets.push(body.max_tokens);return answer({},true)}
      const region=payload.imageRegion;
      assert.equal(region.fullHeight,3600);
      const bitmap=nativeImage.createFromDataURL(img.image_url.url);
      assert.ok(!bitmap.isEmpty());
      if(missingTop&&region.y===0)return answer({},true);
      if(retrying)recoveredRegions.push(region);
      const marker='清单片段 '+region.x+'-'+region.y;
      regions.add(marker);
      return answer({facts:[marker],uncertainties:[],next:null});
    }
    finals++;
    assert.ok(regions.size>=2,'Each region contributes to the review');
    const material=payload.materials.find(m=>m.name==='年度展览清单.png');
    for(const marker of regions)assert.ok(material.text.includes(marker),marker);
    assert.doesNotMatch(JSON.stringify(payload),/截断占位内容|data:image/);
    return answer({reply:'已读完整份清单，待确认归档。',operations:[{kind:'entry',action:'create',id:'new:exhibit',
      data:{name:'年度清单',body:'展览清单'},sources:[material.id]}]});
  };
  try{
    await evaluate("api('configure',{base:'https://archive-smoke.invalid/v1',model:'fixture',key:'offline-fixture'})");
    await evaluate('openArchiveAgent(null,true)');
    const before=await evaluate('session.revision');
    await evaluate(`(async()=>{
      const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=3600;
      const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1000,3600);ctx.fillStyle='black';ctx.font='24px sans-serif';
      for(let i=0;i<60;i++)ctx.fillText('Exhibit '+i,12,40+i*59);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png')),transfer=new DataTransfer();
      transfer.items.add(new File(['年度材料说明'],'目录说明.txt',{type:'text/plain'}));
      transfer.items.add(new File([blob],'年度展览清单.png',{type:'image/png'}));
      const picker=agentPane.querySelector('#archive-materials');picker.files=transfer.files;picker.dispatchEvent(new Event('change',{bubbles:true}));
      agentPane.querySelector('#archive-agent-input').value='请按清单新建履历。';
      await agentPane.querySelector('#archive-send').onclick();
    })()`);
    await waitFor("!!agentPane.querySelector('#archive-apply')");
    assert.ok(budgets.length>=2&&Math.max(...budgets)>budgets[0]);
    assert.equal(notes,1);assert.equal(finals,1);assert.equal(await evaluate('session.revision'),before);
    assert.doesNotMatch(await evaluate("agentPane.textContent"),/截断占位内容|减少本轮生成/);
    missingTop=true;regions.clear();
    await evaluate("agentPane.querySelector('#archive-agent-input').value='再次核对清单中的编号后拟一条履历';agentPane.querySelector('#archive-send').onclick()");
    assert.equal(await evaluate("!!agentPane.querySelector('#archive-apply')"),false);
    assert.ok(await evaluate("!!agentPane.querySelector('[data-reread-materials]')"));
    assert.equal(notes,2);assert.equal(finals,2);
    missingTop=false;retrying=true;
    const wholeImageCalls=budgets.length;
    await evaluate("agentPane.querySelector('[data-reread-materials]').onclick()");
    await waitFor("!!agentPane.querySelector('#archive-apply')");
    assert.equal(notes,2);assert.equal(budgets.length,wholeImageCalls);
    assert.deepEqual(recoveredRegions.map(r=>[r.y,r.depth]),[[0,3]]);
    assert.equal(await evaluate('session.revision'),before);
    return calls;
  }finally{
    globalThis.fetch=previous;
    await evaluate("api('configure',{base:'https://api.deepseek.com',model:'deepseek-flash',clear:true})");
    await evaluate("document.querySelector('#agent-dock-hide').click()");
  }
}
module.exports={run};
