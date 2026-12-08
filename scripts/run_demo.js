const fs=require('fs'),path=require('path'),Q=require('../qc.js');const D=f=>path.join(__dirname,'..','data','kaggle-real-plus-synthetic',f);
const rd=f=>{const L=fs.readFileSync(f,'utf8').trim().split(/\r?\n/);const H=L[0].split(',');return L.slice(1).map(l=>{const v=[];let cur='',iq=false;for(const ch of l){if(ch=='"'){iq=!iq}else if(ch==','&&!iq){v.push(cur);cur=''}else cur+=ch}v.push(cur);return Object.fromEntries(H.map((h,i)=>[h,v[i]]))})};
const res=Q.run({plots:rd(D('kaggle_plot_list.csv')),kml:Q.parseKML(fs.readFileSync(D('kaggle_boundaries_SYNTHETIC.kml'),'utf8')),survey:rd(D('kaggle_survival_SYNTHETIC.csv'))},{asOf:'2026-12-05'});
console.log(JSON.stringify(res.totals));console.log(JSON.stringify(res.columns));
const cnt={};for(const f of res.flags){const k=f.sev+' | '+f.cat+' | '+f.check;cnt[k]=(cnt[k]||[]);cnt[k].push(f.plot)}
for(const [k,v] of Object.entries(cnt))console.log(k,'x'+v.length,v.slice(0,8).join(' '));
console.log('bySpecies',JSON.stringify(res.bySpecies.slice(0,5).map(s=>s.name+' '+s.survival)));
