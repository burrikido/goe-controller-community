'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const api=require('../lib/api');
const originalLoad=Module._load;
let response;
let queued=0;
api.requestStatus=async()=>{if(response instanceof Error)throw response;return response;};
class FakeDevice{
 constructor(){
  this.caps=new Map([['measure_power',null],['meter_power.imported',null],['meter_power.exported',null],['measure_goe_power.grid_import',null],['measure_goe_power.grid_export',null],['goe_sample',null]]);
  this.opts=new Map();this.settings={host:'192.168.0.10',interval:10,firmware:'Unknown'};this.writes=[];this.adds=[];this.events=[];this.available=true;
  this.homey={setTimeout:()=>++queued,clearTimeout:()=>{},flow:{getDeviceTriggerCard:id=>({trigger:async(_,tokens,state)=>this.events.push({id,tokens,state})})}};
  this.driver={hostFor:()=>null};
 }
 getSettings(){return this.settings;}
 getSetting(k){return this.settings[k];}
 async setSettings(s){Object.assign(this.settings,s);}
 getData(){return {id:'123456'};}
 hasCapability(k){return this.caps.has(k);}
 getCapabilities(){return [...this.caps.keys()];}
 getCapabilityValue(k){return this.caps.get(k);}
 async addCapability(k){this.adds.push(k);this.caps.set(k,null);}
 getCapabilityOptions(k){return this.opts.get(k);}
 async setCapabilityOptions(k,v){this.opts.set(k,v);}
 async setCapabilityValue(k,v){this.caps.set(k,v);this.writes.push([k,v]);}
 getAvailable(){return this.available;}
 async setAvailable(){this.available=true;}
 async setUnavailable(msg){this.available=false;this.errorMessage=msg;}
 error(){}
}
Module._load=function(name,...args){if(name==='homey')return {Device:FakeDevice};return originalLoad.call(this,name,...args)};
const Device=require('../drivers/controller/device');
Module._load=originalLoad;
function data(grid=500){return {typ:'controller',sse:'123456',fwv:'1.5.0',ccn:['Home','Grid','Solar'],ccp:[1000,grid,500],cec:[[200000,0],[100000,50000],[100000,0]],usv:[{u1:230,u2:231,u3:232,uN:0}],isv:[{i:2,p:500,f:.95}],cpc:[[1,2,3],[1,1,1],[1,0,0]]};}
test('device polling adds optional capabilities once and publishes grid power and native energy',async()=>{
 response=data();const dev=new Device();await dev.onInit();assert.equal(dev.getAvailable(),true);
 assert.equal(dev.getCapabilityValue('measure_power'),500);assert.equal(dev.getCapabilityValue('meter_power.imported'),100);
 assert.equal(dev.getCapabilityValue('meter_power.exported'),50);assert.equal(dev.getCapabilityValue('measure_goe_power.home'),1000);
 assert.equal(dev.getCapabilityValue('measure_voltage.v1_l2'),231);
 assert.equal(dev.getSetting('firmware'),'1.5.0');assert.equal(dev.events.length,0);
 const adds=dev.adds.length;dev.writes=[];await dev.poll();
 assert.equal(dev.adds.length,adds);assert.ok(dev.writes.every(([id])=>id==='goe_sample'));
 response=data(-1500);await dev.poll();assert.equal(dev.freshSurplus(),1500);assert.equal(dev.events[0].id,'surplus_above');
 assert.equal(dev.events[0].state.previous,0);assert.equal(dev.events[0].state.current,1500);
 response=Error('Offline');await dev.poll();assert.equal(dev.getAvailable(),false);assert.throws(()=>dev.freshSurplus(),/stale/);
 response=data(-2000);await dev.poll();assert.equal(dev.getAvailable(),true);assert.equal(dev.events.length,1);
 await dev.onDeleted();await dev.poll();assert.equal(dev.disposed,true);
});
test('native grid counter rollback is withheld, not sent as zero or decreased reading',async()=>{
 response=data();const dev=new Device();await dev.onInit();response=data();
 response.cec[1]=[1000,0];dev.writes=[];await dev.poll();
 assert.equal(dev.getAvailable(),false);assert.match(dev.errorMessage,/counter decreased/);
 assert.equal(dev.getCapabilityValue('meter_power.imported'),100);assert.equal(dev.writes.length,0);
 await dev.onDeleted();
});
test('paired serial mismatch rejected and discovery cannot silently change meter',async()=>{
 response=data();const dev=new Device();await dev.onInit();response={...data(),sse:'654321'};
 await dev.poll();assert.equal(dev.getAvailable(),false);assert.match(dev.errorMessage,/different controller/);
 await dev.onDeleted();
});
