const assert = require('node:assert/strict');
const test = require('node:test');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const vm = require('node:vm');
const cwd = resolve(__dirname, '..', 'src');
const {empty,parseState,decide,matches} = require(resolve(cwd,'demo.cjs'));
const source = readFileSync(resolve(cwd,'experience.js'),'utf8');
const start = source.indexOf('const KEY = ');
const end = source.indexOf('export const useDemo');
assert.ok(start >= 0 && end > start);
const provider = source.slice(start,end).replace('export function','function').replace(
  /  return \(\s*<Context\.Provider[\s\S]*?<\/Context\.Provider>\s*\);/u,
  '  return { state, ready, notice, save, retryLoad: typeof retryLoad === "function" ? retryLoad : undefined };');
assert.ok(!provider.includes('<Context.Provider'));
const delay = () => new Promise(resolve=>setImmediate(resolve));
function startDemo(stored) {
  let i=0, effect, effectsDeps, slots=[], calls=[];
  const next = (initial) => {
    const n = i++;
    if (!Object.hasOwn(slots,n)) slots[n] = typeof initial === 'function' ? initial() : initial;
    return n;
  };
  const ctx=vm.createContext({
    createContext: () => null,
    useState(initial){const n=next(initial);return [slots[n], value=>{slots[n]=typeof value === "function" ? value(slots[n]) : value;}];},
    useEffect(callback,deps){if (!effectsDeps || deps.some((v,i)=>v!==effectsDeps[i])) {if(effect)effect();effectsDeps=deps;effect=callback();}},
    React:{useRef(value){return slots[next({current:value})];}},
    AsyncStorage:{
      async getItem(key){calls.push(['get',key]);if(stored.readError)throw Error();return stored.data;},
      async setItem(key,value){calls.push(['set',key]);if(stored.writeError)throw Error();if(stored.waitWrite)await stored.waitWrite;stored.data=value;},
      async removeItem(key){calls.push(['remove',key]);if(stored.resetError)throw Error();stored.data=null;}
    },
    empty,parseState
  });
  const run=vm.runInContext(provider+'\nDemoProvider',ctx);
  return {render(){i=0;return run({});},calls,unmount(){effect();}};
}
const demoWithName = () => ({ nickname:'Demo Orbit',decisions:{} });
test('initial hydration blocks writes; verified save and cold hydration restore the synthetic match',async()=>{
  const disk={data:null}, app=startDemo(disk);
  const loading=app.render();
  assert.equal(loading.ready,false);
  assert.equal(await loading.save(demoWithName),false);
  await delay();
  const ready=app.render();
  assert.equal(ready.ready,true);
  assert.equal(await ready.save(demoWithName),true);
  assert.equal(await app.render().save(prev=>decide(prev,'gina','like')),true);
  app.unmount();
  const cold=startDemo(disk);
  cold.render();await delay();
  const restored=cold.render();
  assert.equal(restored.state.nickname,'Demo Orbit');
  assert.deepEqual(matches(restored.state).map(p=>p.id),['gina']);
  assert.equal(JSON.parse(disk.data).version,1);
  assert.ok(app.calls.concat(cold.calls).every(([,key])=>key==='heartpulse.demo.v1'));
});
test('reset only clears the displayed demo after storage confirms removal',async()=>{
  const disk={data:JSON.stringify({...demoWithName(),version:1}),resetError:true}, app=startDemo(disk);
  app.render();await delay();
  assert.equal(await app.render().save(empty,true),false);
  assert.equal(app.render().state.nickname,'Demo Orbit');
  assert.match(app.render().notice,/nicht lokal gespeichert/);
  assert.ok(disk.data);
  disk.resetError=false;
  assert.equal(await app.render().save(empty,true),true);
  assert.equal(disk.data,null);
  assert.equal(app.render().notice,'');
  const cold=startDemo(disk);
  cold.render();await delay();
  assert.deepEqual(cold.render().state,empty());
});
test('rejected writes preserve state, and an in-flight save excludes concurrent reset',async()=>{
  const disk={data:null,writeError:true}, app=startDemo(disk);
  app.render();await delay();
  assert.equal(await app.render().save(demoWithName),false);
  assert.deepEqual(app.render().state,empty());
  disk.writeError=false;
  let done;
  disk.waitWrite=new Promise(resolve=>{done=resolve;});
  const pending=app.render().save(demoWithName);
  assert.equal(await app.render().save(empty,true),false);
  assert.equal(app.calls.some(([name])=>name==='remove'),false);
  done();
  assert.equal(await pending,true);
  assert.equal(app.render().state.nickname,'Demo Orbit');
});

test('read failure cannot overwrite existing demo, retry restores it before writes',async()=>{
  const existing=JSON.stringify({nickname:'Sonnenwind',decisions:{gina:'like'},version:1});
  const disk={data:existing,readError:true},app=startDemo(disk);
  app.render();await delay();
  const failed=app.render();
  assert.equal(failed.ready,false,'failed read must not enable writes');
  assert.match(failed.notice,/Speicher ist nicht lesbar/);
  assert.equal(await failed.save(demoWithName),false);
  assert.equal(await failed.save(empty,true),false);
  assert.equal(disk.data,existing);
  assert.equal(app.calls.filter(([name])=>name==='get').length,1);
  assert.equal(typeof failed.retryLoad,'function');
  disk.readError=false;failed.retryLoad();app.render();await delay();
  const resumed=app.render();
  assert.equal(resumed.ready,true);
  assert.equal(resumed.notice,'');
  assert.equal(resumed.state.nickname,'Sonnenwind');
  assert.deepEqual(matches(resumed.state).map(p=>p.id),['gina']);
  assert.ok(app.calls.every(([name])=>name==='get'),'retry performs no writes');
  assert.equal(await resumed.save(demoWithName),true);
});
test('a failed retry remains blocked and the next retry can recover',async()=>{
  const existing=JSON.stringify({nickname:'Sonnenwind',decisions:{},version:1});
  const disk={data:existing,readError:true},app=startDemo(disk);
  app.render();await delay();
  app.render().retryLoad();app.render();await delay();
  assert.equal(app.render().ready,false);
  assert.match(app.render().notice,/Speicher ist nicht lesbar/);
  assert.equal(await app.render().save(demoWithName),false);
  assert.equal(disk.data,existing);
  disk.readError=false;app.render().retryLoad();app.render();await delay();
  assert.equal(app.render().state.nickname,'Sonnenwind');
  assert.equal(app.render().ready,true);
  assert.equal(app.calls.length,3);
  assert.ok(app.calls.every(([method])=>method==='get'));
});

test('successive saves from the same render preserve both committed decisions',async()=>{
  const disk={data:JSON.stringify({...demoWithName(),version:1})},app=startDemo(disk);
  app.render();await delay();
  const rendered=app.render();
  assert.equal(await rendered.save(prev=>decide(prev,'gina','like')),true);
  // React may defer rendering a state update after the asynchronous write.
  assert.equal(await rendered.save(prev=>decide(prev,'alex','pass')),true);
  assert.deepEqual(JSON.parse(disk.data).decisions,{gina:'like',alex:'pass'});
  assert.deepEqual(app.render().state.decisions,{gina:'like',alex:'pass'});
});

test('stale duplicate decisions cannot change persistence or report a new action',async()=>{
  const disk={data:JSON.stringify({...demoWithName(),version:1})},app=startDemo(disk);
  app.render();await delay();
  const rendered=app.render();
  assert.equal(await rendered.save(prev=>decide(prev,'gina','like')),true);
  const writes=app.calls.filter(([method])=>method==='set').length;
  assert.equal(await rendered.save(prev=>decide(prev,'gina','pass')),false);
  assert.equal(app.calls.filter(([method])=>method==='set').length,writes);
  assert.deepEqual(JSON.parse(disk.data).decisions,{gina:'like'});
});
