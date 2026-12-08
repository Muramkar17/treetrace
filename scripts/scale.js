const Q=require('../qc.js');const N=+process.argv[2];let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
const sy=['ra','ma','ki','sh','an','go','pa','la','vi','su','de','na','ya','re','ddy'];const nm=()=>{let a='';for(let k=0;k<3;k++)a+=sy[Math.floor(rnd()*sy.length)];let b='';for(let k=0;k<3;k++)b+=sy[Math.floor(rnd()*sy.length)];return a+' '+b};const plots=[],kml=[],survey=[];const per=Math.ceil(Math.sqrt(N));
for(let i=0;i<N;i++){const gx=i%per,gy=Math.floor(i/per);const lon=78+gx*0.0009,lat=20+gy*0.0009;const s=0.0006+rnd()*0.0004;// some overlap neighbours
 const ring=[[lon,lat],[lon+s,lat],[lon+s,lat+s],[lon,lat+s],[lon,lat]];const id='P'+i;const v='Village'+(i%(+process.argv[3]||200));
 kml.push({name:id,attrs:{},polys:[[ring]],point:null});
 plots.push({'Plot ID':id,'Farmer':nm(),'Village':v,'Area (ha)':(0.45+rnd()*0.3).toFixed(2),'Species':['Mango','Teak','Neem'][i%3],'Planting date':'2023-07-01','Trees planted':String(200+(i%50)),'Lat':(lat+s/2).toFixed(6),'Lon':(lon+s/2).toFixed(6)});
 survey.push({'Plot ID':id,'Survey date':'2026-06-01','Trees checked':'100','Trees alive':String(60+Math.floor(rnd()*40)),'Lat':(lat+s/2).toFixed(6),'Lon':(lon+s/2).toFixed(6)});}
const t=Date.now();const r=Q.run({plots,kml,survey},{asOf:'2026-12-07'});const ms=Date.now()-t;
const ov=r.flags.filter(f=>/Overlap|Duplicate polygon/.test(f.check)).length;
console.log(JSON.stringify({N,ms,flags:r.flags.length,overlapFlags:ov,dupFarmer:r.flags.filter(f=>f.check=='Possible duplicate farmer').length,heapMB:Math.round(process.memoryUsage().heapUsed/1e6)}));
