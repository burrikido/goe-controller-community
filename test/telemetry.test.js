'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {decode,crossed}=require('../lib/telemetry');
const {FIELDS,isPrivateIPv4,validateSettings,requestStatus}=require('../lib/api');
const manifest=require('../app.json');
function sample(){return {
  typ:'controller',sse:'123456',fwv:'1.5.0',ccn:['Home','Grid','Car','Relais','Solar','Akku','Custom 1'],
  ccp:[1085,510,0,null,575,null,null],
  cec:[[32989160,0],[27599646,6780454],[6066673,8],[0,0],[15228957,3057733],[0,0],[0,0]],
  cpc:[[2,4,2,null],[1,3,1,null],[null,null,null,null],[null,null,null,null],[1,1,1,null]],
  ccf:[[1,1,0,0,0,0,0],[1,0,0,0,1,0,0]],
  usn:['Internal'],usv:[{u1:241.3,u2:234.4,u3:239.1,uN:1.09}],
  isn:['Internal 1','Internal 2'],isv:[{i:1.04,p:-20.1,f:-.08},{i:2.99,p:587.2,f:.838}],
  ips:[0,1],iim:[false,false],rssi:-40,rbt:120000,rbc:4,
};}
test('realistic controller: signed grid W, Wh converted exactly once to kWh',()=>{
 const s=decode(sample());
 assert.equal(s.values.measure_power,510);
 assert.equal(s.values['meter_power.imported'],27599.646);
 assert.equal(s.values['meter_power.exported'],6780.454);
 assert.equal(s.values['measure_goe_power.home'],1085);
 assert.equal(s.values['measure_goe_power.solar'],575);
 assert.equal(s.values['measure_goe_power.car'],0);
 assert.equal(s.values['measure_goe_power.grid_export'],0);
 assert.equal(s.values['measure_goe_power.grid_import'],510);
});
test('negative grid is export and positive surplus; category index not hard-coded',()=>{
 const d=sample();[d.ccn[0],d.ccn[1]]=[d.ccn[1],d.ccn[0]];[d.cec[0],d.cec[1]]=[d.cec[1],d.cec[0]];d.ccp[0]=-1500;d.ccp[1]=100;
 const s=decode(d);assert.equal(s.values.measure_power,-1500);assert.equal(s.values['measure_goe_power.grid_export'],1500);assert.equal(s.values['measure_goe_power.grid_import'],0);assert.equal(s.values['meter_power.exported'],6780.454);
});
test('all configured measurements: voltage, phase currents, six clamp values, signed power factor',()=>{
 const s=decode(sample());
 assert.equal(s.values['measure_voltage.v1_l1'],241.3);
 assert.equal(s.values['measure_current.grid_l2'],3);
 assert.equal(s.values['measure_current.clamp2'],2.99);
 assert.equal(s.values['measure_goe_power.clamp1'],-20);
 assert.equal(s.values['measure_goe_pf.clamp1'],-.08);
 assert.equal(s.values.measure_goe_uptime,120);
 assert.equal(s.diagnostics.invertCurrentMeasurement[0],false);
});
test('unused categories omitted, missing optional measurement stays null, actual zero retained',()=>{
 const d=sample();d.isv[0].i=null;
 const s=decode(d);
 assert.ok(!Object.hasOwn(s.values,'measure_goe_power.battery'));
 assert.ok(!Object.hasOwn(s.values,'measure_goe_power.relay'));
 assert.equal(s.values['measure_current.clamp1'],null);
 assert.equal(s.values['measure_goe_power.car'],0);
});
test('custom category appears only if configured, including historical counter',()=>{
 const d=sample();d.ccn[6]='Workshop';d.ccp[6]=454;d.cec[6]=[12000,0];
 const s=decode(d);
 assert.equal(s.values['measure_goe_power.category7'],454);
 assert.equal(s.titles['measure_goe_power.category7'],'Workshop power');
 assert.equal(s.values['meter_goe_energy.category7_in'],12);
});
test('reject charger, different serial, malformed counters and ambiguous grid identity',()=>{
 assert.throws(()=>decode({...sample(),typ:'charger'}),/not a go-e Controller/);
 assert.throws(()=>decode(sample(),'999999'),/different controller/);
 const d=sample();d.cec[1]=[null,1];assert.throws(()=>decode(d),/incomplete/);
 const duplicate=sample();duplicate.ccn[2]='Grid';assert.throws(()=>decode(duplicate),/Unique Grid/);
 const absent=sample();absent.ccp[1]=null;assert.throws(()=>decode(absent),/incomplete/);
 const invalid=sample();invalid.ccp[1]='0';assert.throws(()=>decode(invalid),/incomplete/);
});
test('diagnostic data strips secrets and unknown text, preserves numeric measurements',()=>{
 const d=sample();d.mecd={power:20,secret:111,token:'never',password:'not',unverified:'text'};
 const s=decode(d);assert.deepEqual(s.diagnostics.externalMeterNumericData,{power:20,unverified:null});
});
test('watt threshold only fires on crossings without false initial sample',()=>{
 assert.equal(crossed(0,1200,1000,'above'),true);assert.equal(crossed(1200,1300,1000,'above'),false);
 assert.equal(crossed(1300,800,1000,'below'),true);assert.equal(crossed(null,1200,1000,'above'),false);
});
test('native Homey energy config has exactly one cumulative device and independent counters',()=>{
 const d=manifest.drivers[0];assert.equal(d.energy.cumulative,true);
 assert.equal(d.energy.cumulativeImportedCapability,'meter_power.imported');
 assert.equal(d.energy.cumulativeExportedCapability,'meter_power.exported');
 assert.ok(d.capabilities.includes('measure_power'));
 assert.ok(d.capabilities.includes('meter_power.imported'));
 assert.ok(d.capabilities.includes('meter_power.exported'));
 assert.equal(manifest.drivers.length,1);assert.ok(Object.values(manifest.capabilities).every(c=>c.setable===false));
 assert.ok(!manifest.flow.actions?.length);
});
test('only private LAN hosts and reasonable intervals; no arbitrary URL or credentials',()=>{
 assert.equal(validateSettings({host:'192.168.0.15'}).interval,10);
 assert.equal(validateSettings({host:'go-econtroller_123456.local.'}).host,'go-econtroller_123456.local');
 for(const host of ['https://192.168.0.15','8.8.8.8','127.0.0.1','169.254.1.1','192.168.0.15:8080','user:pass@192.168.0.1','intranet.example.com','192.168.0.1/api/set'])assert.throws(()=>validateSettings({host}));
 assert.throws(()=>validateSettings({host:'192.168.0.3',interval:1}));
 assert.ok(isPrivateIPv4('172.16.1.2'));assert.equal(isPrivateIPv4('172.32.1.2'),false);
});
test('fixed filtered GET path, never request cloud/config credentials, no redirect follow',async()=>{
 const {EventEmitter}=require('node:events');
 let calls=0;
 function simulated(status,payload){return{request(options,cb){
  calls++;assert.equal(options.method,'GET');assert.match(options.path,/^\/api\/status\?filter=/);
  assert.equal(options.port,80);assert.ok(!options.path.includes('api/set'));assert.ok(!FIELDS.some(k=>['wifis','data','dll','mcu','mtp','pco','scan'].includes(k)));
  const req=new EventEmitter();req.destroy=()=>{};req.end=()=>{const res=new EventEmitter(); res.statusCode=status;res.resume=()=>{};cb(res);res.emit('data',Buffer.from(payload));res.emit('end');};return req;
 }};}
 const value=await requestStatus('192.168.0.3',simulated(200,JSON.stringify(sample())));assert.equal(value.typ,'controller');
 await assert.rejects(requestStatus('192.168.0.3',simulated(302,'{}')),/HTTP 302/);
 await assert.rejects(requestStatus('192.168.0.3',simulated(200,'not JSON')),/invalid JSON/);
 await assert.rejects(requestStatus('192.168.0.3',simulated(200,'x'.repeat(70000))),/size limit/);
 assert.equal(calls,4);
});
test('every telemetry capability for a configured controller is registered in the driver manifest',()=>{
 const d=sample();d.ccn=Array.from({length:16},(_,i)=>i===1?'Grid':i===0?'Home':i===2?'Car':i===3?'Relais':i===4?'Solar':i===5?'Akku':'Custom '+i);
 d.ccp=Array(16).fill(100);d.cec=Array.from({length:16},()=>[10000,5000]);d.cpc=Array.from({length:16},()=>[1,2,3,0]);
 d.isv=Array.from({length:6},()=>({i:1,p:100,f:.9}));d.usv=Array.from({length:4},()=>({u1:230,u2:230,u3:230,uN:0}));
 d.rssi=-50;d.rbt=3000;d.rbc=2;d.bri=200;d.mro=8;d.mwo=0;d.awcp=0.25;
 const registered=new Set(manifest.drivers[0].capabilities);
 const s=decode(d);for(const id of Object.keys(s.values))assert.ok(registered.has(id),'Undeclared '+id);
 assert.ok(registered.has('goe_sample'));
});
test('all custom and per-reading icons are valid local SVG assets, native energy unchanged',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const {iconFor}=require('../lib/icons');const root=path.join(__dirname,'..');
 for (const id of manifest.drivers[0].capabilities){
   const icon=iconFor(id);
   assert.equal(manifest.drivers[0].capabilitiesOptions[id].icon,icon);
   assert.ok(fs.existsSync(path.join(root,icon)));
 }
 assert.ok(fs.readFileSync(path.join(root,'assets/icon.svg'),'utf8').includes('community-meter-controller-root'));
 assert.equal(iconFor('measure_goe_power.solar'),'/assets/energy-icons/photovoltaik.svg');
 assert.equal(iconFor('measure_goe_power.home'),'/assets/energy-icons/smart-home.svg');
 assert.equal(manifest.drivers[0].energy.cumulative,true);
});
