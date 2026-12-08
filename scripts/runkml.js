const fs=require('fs'),Q=require('../qc.js');
const f=process.argv[2];const t0=Date.now();
const kml=Q.parseKML(fs.readFileSync(f,'utf8'));const t1=Date.now();
const nP=kml.filter(k=>k.polys.length).length,nPt=kml.filter(k=>!k.polys.length&&k.point).length;
console.log('placemarks',kml.length,'polygons',nP,'pointsOnly',nPt,'parse ms',t1-t0);
const ak={};kml.forEach(k=>Object.keys(k.attrs).forEach(a=>ak[a]=(ak[a]||0)+1));console.log('attr keys',JSON.stringify(ak));
console.log('sample attrs poly',JSON.stringify(kml.find(k=>k.polys.length)?.attrs),'name',kml.find(k=>k.polys.length)?.name);
console.log('sample attrs pt',JSON.stringify(kml.find(k=>!k.polys.length)?.attrs),'name',kml.find(k=>!k.polys.length)?.name);
const res=Q.run({kml},{asOf:'2026-12-07'});const t2=Date.now();
console.log('run ms',t2-t1);console.log(JSON.stringify(res.totals));console.log(JSON.stringify(res.columns));
const cnt={};for(const x of res.flags){const k=x.sev+' | '+x.cat+' | '+x.check;(cnt[k]=cnt[k]||[]).push(x.plot+': '+x.detail)}
for(const [k,v] of Object.entries(cnt))console.log(k,'x'+v.length,'\n   ',v.slice(0,4).join('\n    '));
fs.writeFileSync(f+'.flags.json',JSON.stringify(res.flags));
