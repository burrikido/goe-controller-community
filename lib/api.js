'use strict';
const http = require('node:http');
const net = require('node:net');
const dns = require('node:dns');
const FIELDS = Object.freeze(['typ','sse','fwv','ccn','ccp','cec','cpc','ccf','usn','usv','isn','isv','ips','iim','rssi','rbc','rbt','bri','awcp','mece','mecd','mro','mwo']);
function isPrivateIPv4(s) {
  if (net.isIP(s) !== 4) return false;
  const [a,b]=s.split('.').map(Number);
  return a===10 || a===192&&b===168 || a===172&&b>=16&&b<=31;
}
function validateHost(input) {
  const host=String(input??'').trim().toLowerCase().replace(/\.$/,'');
  if (isPrivateIPv4(host) || /^[a-z0-9][a-z0-9_-]{0,62}\.local$/.test(host)) return host;
  throw Error('Enter a private LAN IPv4 address or the controller’s .local hostname');
}
function validateSettings(settings) {
  const interval=Number(settings.interval??10);
  if (!Number.isInteger(interval)||interval<5||interval>300) throw Error('Polling interval must be 5–300 seconds');
  return {host:validateHost(settings.host),interval};
}
const agent = new http.Agent({keepAlive:true,maxSockets:2,maxFreeSockets:1,timeout:10000});
function requestStatus(host, transport=http) {
  host=validateHost(host);
  return new Promise((resolve,reject)=>{
    let settled=false, req, timer;
    function done(err,val) { if(settled)return;settled=true;clearTimeout(timer);err?reject(err):resolve(val); }
    // Never follow redirects, never query unfiltered /api/status, never send /api/set.
    try {
      req=transport.request({
        hostname:host,port:80,path:'/api/status?filter='+FIELDS.join(','),method:'GET',agent,
        headers:{Accept:'application/json'}, family:4,
        lookup(name,opts,cb) {
          dns.lookup(name,{family:4,all:false},(err,address,family)=>{
            if(err)return cb(err);
            if(!isPrivateIPv4(address))return cb(Error('Resolved address is not on a private LAN'));
            if(opts.all)return cb(null,[{address,family}]);
            cb(null,address,family);
          });
        }
      },res=>{
        if(res.statusCode!==200){res.resume();return done(Error('Controller HTTP '+res.statusCode+' — check local HTTP API v2')); }
        let count=0; const chunks=[];
        res.on('data',chunk=>{
          count+=chunk.length;
          if(count>65536){done(Error('Controller response exceeds size limit'));req.destroy();return;}
          chunks.push(chunk);
        });
        res.on('end',()=>{
          if(settled)return;
          try {
            const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if(!data||typeof data!=='object'||Array.isArray(data))throw Error();
            done(null,data);
          } catch {done(Error('Controller sent invalid JSON'));}
        });
        res.on('error',()=>done(Error('Controller connection interrupted')));
        res.on('aborted',()=>done(Error('Controller connection interrupted')));
      });
      timer=setTimeout(()=>{done(Error('Controller connection timed out'));req.destroy();},6500);
      req.on('error',()=>done(Error('Cannot reach local controller — check its address and API')));
      req.end();
    } catch {done(Error('Cannot start local controller request'));}
  });
}
module.exports={FIELDS,isPrivateIPv4,validateHost,validateSettings,requestStatus};
