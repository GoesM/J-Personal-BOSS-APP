'use strict';
const { DatabaseSync } = require('node:sqlite');

// USD per million tokens, DeepSeek published peak rates, 2026-11-21.
const flash = {input:0.30, cached:0.006, output:1.20};
function referenceRates({base, model}) {
  if (!/^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/.test(base)) return null;
  if (['deepseek-flash','deepseek-v4-flash','deepseek-v4-flash-vision-exp'].includes(model)) return flash;
  return model === 'deepseek-v4-pro' ? {input:1.32,cached:0.044,output:3.96} : null;
}
function parseRates(rates) {
  if (!rates || Object.values(rates).every(v=>v==='' || v==null)) return null;
  const result={};
  for (const key of ['input','output','cached']) {
    const raw=rates[key];
    if (key==='cached' && (raw==='' || raw==null)) {result.cached=result.input;continue}
    if (raw==null || raw==='' || !Number.isFinite(Number(raw)) || Number(raw)<0 || Number(raw)>100000)
      throw Error('请填写有效的输入和输出单价，每百万 Token 为 0 至 100000 美元。');
    result[key]=Number(raw);
  }
  return result;
}
function initializeUsage(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS agent_usage (
    team TEXT NOT NULL, at INTEGER NOT NULL, operation TEXT NOT NULL, model TEXT NOT NULL,
    input INTEGER, output INTEGER, total INTEGER, usd REAL);
    CREATE INDEX IF NOT EXISTS agent_usage_time ON agent_usage(team,at);
    CREATE TRIGGER IF NOT EXISTS remove_team_usage AFTER DELETE ON teams
      BEGIN DELETE FROM agent_usage WHERE team=OLD.id; END;`);
}
const count=v=>Number.isSafeInteger(v) && v>=0 ? v : null;
function record(db,team,op,config,usage,at=Date.now()) {
  const input=count(usage?.prompt_tokens), output=count(usage?.completion_tokens);
  const total=count(usage?.total_tokens) ?? (input!==null && output!==null ? input+output : null);
  const rates=config.rates || referenceRates(config);
  const hits=count(usage?.prompt_cache_hit_tokens) ?? count(usage?.prompt_tokens_details?.cached_tokens) ?? 0;
  const cost=rates && input!==null && output!==null && hits<=input
    ? ((input-hits)*rates.input+hits*rates.cached+output*rates.output)/1e6 : null;
  db.prepare(`INSERT INTO agent_usage SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM teams WHERE id=?)`)
    .run(team,at,op,config.model,input,output,total,cost,team);
}
// Own the original database connection until the response arrives, even across directory switches.
async function track(file,team,op,config,call) {
  const db=new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=3000');
    return await call({...config, recordUsage:usage=>record(db,team,op,config,usage)});
  } finally {db.close()}
}
function report(db,team,range,now=Date.now()) {
  if (!['24h','7d','30d'].includes(range)) throw Error('未知统计时段');
  const hourly=range==='24h', length=hourly?24:parseInt(range);
  const buckets=Array.from({length},(_,i)=>{
    const start=new Date(now);
    if (hourly) start.setTime(now-(length-i)*3600000);
    else {start.setHours(0,0,0,0);start.setDate(start.getDate()-length+1+i)}
    return {at:start.getTime(),calls:0,tokens:0,usd:0,unknownTokens:0,unknownCost:0};
  });
  const rows=db.prepare('SELECT * FROM agent_usage WHERE team=? AND at BETWEEN ? AND ? ORDER BY at,rowid').iterate(team,buckets[0].at,now);
  let index=0;const recent=[];
  for (const row of rows) {
    while (index+1<length && row.at>=buckets[index+1].at) index++;
    const b=buckets[index]; b.calls++;
    if (row.total===null) b.unknownTokens++; else b.tokens+=row.total;
    if (row.usd===null) b.unknownCost++; else b.usd+=row.usd;
    recent.push({at:row.at,operation:row.operation,model:row.model,total:row.total,usd:row.usd});
    if (recent.length>6) recent.shift();
  }
  return {buckets,recent:recent.reverse(),now};
}
module.exports={parseRates,referenceRates,initializeUsage,track,record,report};
