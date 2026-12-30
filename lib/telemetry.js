'use strict';
const isN=v=>typeof v==='number'&&Number.isFinite(v);
function number(v,dec=1,min=-Infinity,max=Infinity) {
  return isN(v)&&v>=min&&v<=max?Number(v.toFixed(dec)):null;
}
function label(value,fallback) {
  return typeof value==='string' && value.trim() ? value.replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,55)||fallback : fallback;
}
const BASE=['measure_power','meter_power.imported','meter_power.exported'];
const fixed={
  'measure_power':'Grid power (import + / export −)',
  'meter_power.imported':'Grid import energy',
  'meter_power.exported':'Grid export energy',
  'measure_goe_power.grid_import':'Grid import',
  'measure_goe_power.grid_export':'Grid export / surplus',
};
function decode(d,expectedSerial) {
  if(!d||d.typ!=='controller')throw Error('This is not a go-e Controller');
  const serial=String(d.sse??'');
  if(!/^\d{4,20}$/.test(serial))throw Error('Controller serial number missing');
  if(expectedSerial&&serial!==String(expectedSerial))throw Error('Address belongs to a different controller');
  if(!Array.isArray(d.ccn)||!Array.isArray(d.ccp)||!Array.isArray(d.cec))throw Error('Controller category telemetry is missing');
  const normalized=d.ccn.map(x=>typeof x==='string'?x.trim().toLowerCase():'');
  const grid=normalized.indexOf('grid');
  if(grid<0||normalized.lastIndexOf('grid')!==grid)throw Error('Unique Grid category required');
  const gridPower=number(d.ccp[grid],0,-1e7,1e7);
  const gridEnergy=d.cec[grid];
  const imported=number(isN(gridEnergy?.[0])?gridEnergy[0]/1000:null,3,0);
  const exported=number(isN(gridEnergy?.[1])?gridEnergy[1]/1000:null,3,0);
  if(gridPower===null||imported===null||exported===null)throw Error('Grid readings incomplete; check measurement configuration');
  const values={}, titles={};
  function put(id,title,val) {values[id]=val;titles[id]=title;}
  put('measure_power',fixed.measure_power,gridPower);
  put('meter_power.imported',fixed['meter_power.imported'],imported);
  put('meter_power.exported',fixed['meter_power.exported'],exported);
  put('measure_goe_power.grid_import',fixed['measure_goe_power.grid_import'],Math.max(0,gridPower));
  put('measure_goe_power.grid_export',fixed['measure_goe_power.grid_export'],Math.max(0,-gridPower));
  const canonical={home:'home',car:'car',solar:'solar',akku:'battery',relais:'relay'};
  for(let i=0;i<Math.min(d.ccn.length,16);i++){
    const name=label(d.ccn[i],'Category '+(i+1)), key=normalized[i];
    const power=number(d.ccp[i],0,-1e7,1e7), e=d.cec[i], ph=d.cpc?.[i];
    // Unconfigured category reports null power/current plus zero counters; omit it.
    const active=power!==null || (Array.isArray(ph)&&ph.some(isN)) ||
      (Array.isArray(e)&&e.some(v=>isN(v)&&v>0)) ||
      (Array.isArray(d.ccf)&&d.ccf.some(row=>Array.isArray(row)&&isN(row[i])&&row[i]!==0));
    if(!active&&i!==grid)continue;
    const suffix=i===grid?'grid':Object.hasOwn(canonical,key)&&normalized.indexOf(key)===normalized.lastIndexOf(key)?canonical[key]:'category'+(i+1);
    if(i!==grid){
      put('measure_goe_power.'+suffix,name+' power',power);
      for(const [j,dir] of [[0,'in'],[1,'out']]){
        put('meter_goe_energy.'+suffix+'_'+dir,name+' energy '+dir,number(isN(e?.[j])?e[j]/1000:null,3,0));
      }
    }
    for(const [j,phase] of ['L1','L2','L3','N'].entries()){
      const current=number(ph?.[j],2,-1000,1000);
      if(current!==null)put('measure_current.'+suffix+'_'+phase.toLowerCase(),name+' '+phase+' current',current);
    }
  }
  for(let i=0;i<Math.min(d.usv?.length??0,4);i++){
    const v=d.usv[i], name=label(d.usn?.[i],'Voltage sensor '+(i+1));
    for(const [prop,phase] of [['u1','L1'],['u2','L2'],['u3','L3'],['uN','N']]){
      const n=number(v?.[prop],1,0,1000);
      if(n!==null)put('measure_voltage.v'+(i+1)+'_'+phase.toLowerCase(),name+' '+phase+' voltage',n);
    }
  }
  for(let i=0;i<Math.min(d.isv?.length??0,6);i++){
    const v=d.isv[i], name=label(d.isn?.[i],'Clamp '+(i+1)), s='clamp'+(i+1);
    const phase=['L1','L2','L3','N'][d.ips?.[i]];
    const description='CT '+(i+1)+' · '+name+(phase?' ('+phase+')':'');
    put('measure_current.'+s,description+' current',number(v?.i,2,-1000,1000));
    put('measure_goe_power.'+s,description+' power',number(v?.p,0,-1e7,1e7));
    put('measure_goe_pf.'+s,description+' power factor',number(v?.f,3,-1.001,1.001));
  }
  const diagnostic=[
    ['measure_goe_rssi','Wi-Fi signal',number(d.rssi,0,-150,0)],
    ['measure_goe_uptime','Uptime',number(isN(d.rbt)?d.rbt/1000:null,0,0)],
    ['measure_goe_reboots','Reboots',number(d.rbc,0,0)],
    ['measure_goe_brightness','Display brightness sensor',number(d.bri,0,0)],
    ['measure_goe_modbus_reads','Modbus read operations',number(d.mro,0,0)],
    ['measure_goe_modbus_writes','Modbus write operations',number(d.mwo,0,0)],
    ['measure_goe_tariff','Controller tariff (as reported)',number(d.awcp,3)]
  ];
  for (const [id,title,value] of diagnostic)if(value!==null)put(id,title,value);
  const numericTree=(v,depth=0)=>{
    if(depth>4)return null;
    if(v===null||typeof v==='boolean'||isN(v))return v;
    if(Array.isArray(v))return v.slice(0,32).map(x=>numericTree(x,depth+1));
    if(v&&typeof v==='object'){
      return Object.fromEntries(Object.entries(v).slice(0,32)
        .filter(([k])=>/^[a-zA-Z0-9_]{1,32}$/.test(k)&&!/key|pass|token|secret|credential/i.test(k))
        .map(([k,x])=>[k,numericTree(x,depth+1)]));
    }
    return null;
  };
  const diagnostics={
    categoryNames:d.ccn.slice(0,16).map((v,i)=>label(v,'Category '+(i+1))),
    categoryPowersW:numericTree(d.ccp),categoryEnergyWh:numericTree(d.cec),
    categoryPhaseCurrentsA:numericTree(d.cpc),currentClampCategoryFactors:numericTree(d.ccf),
    voltageSensorNames:Array.isArray(d.usn)?d.usn.slice(0,4).map((v,i)=>label(v,'Voltage '+(i+1))):[],
    voltageSensors:numericTree(d.usv),
    currentSensorNames:Array.isArray(d.isn)?d.isn.slice(0,6).map((v,i)=>label(v,'Clamp '+(i+1))):[],
    currentSensors:numericTree(d.isv),currentPhaseSelections:numericTree(d.ips),
    invertCurrentMeasurement:numericTree(d.iim),
    externalMeterEnabled:typeof d.mece==='boolean'?d.mece:null,
    externalMeterNumericData:numericTree(d.mecd),
  };
  return {serial,firmware:label(d.fwv,'Unknown'),values,titles,diagnostics};
}
function crossed(previous,current,threshold,dir) {
  if(![previous,current,threshold].every(isN)||threshold<0)return false;
  return dir==='above'?previous<=threshold && current>threshold:previous>=threshold && current<threshold;
}
module.exports={decode,number,BASE,crossed};
