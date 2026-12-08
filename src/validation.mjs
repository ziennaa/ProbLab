import {Bloom,Cuckoo,sync,theory,probe,experiment} from './core.mjs';
export function validate(seed=42){
 const rows=[]; const check=(name,fn)=>{try{const result=fn();rows.push({name,pass:result.pass,detail:result.detail})}catch(e){rows.push({name,pass:false,detail:String(e)})}};
 const filters=Array.from({length:3},(_,j)=>{let b=new Bloom(8192,4,seed);for(let i=0;i<300;i++)b.add(j+':'+i);return b});
 const eq=(a,b)=>a.bits.every((v,i)=>v===b.bits[i]);const union=filters[0].clone();filters.slice(1).forEach(b=>union.merge(b));
 check('No false negatives after insertion',()=>({pass:filters.every((b,j)=>Array.from({length:300},(_,i)=>b.has(j+':'+i)).every(Boolean)),detail:'900 known keys checked'}));
 check('Merge preserves membership',()=>({pass:filters.every((_,j)=>Array.from({length:300},(_,i)=>union.has(j+':'+i)).every(Boolean)),detail:'900 keys checked in union'}));
 check('Associativity and commutativity',()=>{let b=filters[2].clone(),c=filters[1].clone();c.merge(filters[0]);b.merge(c);return{pass:eq(b,union),detail:'Reversed and regrouped OR merge'}});
 check('Idempotence',()=>{let b=union.clone();b.merge(union);return{pass:eq(b,union),detail:'Duplicate state delivery'}})
 check('Replica convergence',()=>{let replicas=filters.map(b=>b.clone());for(let a of replicas)for(let b of replicas)b.merge(a);return{pass:replicas.every(b=>eq(b,union)),detail:'Three replicas after gossip'}})
 check('Delta equals full merge',()=>{let b=filters[0].clone();filters.slice(1).forEach(f=>sync(f,b,'delta'));return{pass:eq(b,union),detail:'Compared packed bytes'}})
 check('Incompatible parameters rejected',()=>{let rejected=false;try{union.clone().merge(new Bloom(8192,5,seed))}catch{rejected=true}return{pass:rejected,detail:'Different hash count'}})
 check('Observed error agrees with theory',()=>{let q=20000,p=theory(8192,4,900),actual=probe(union,new Set(),q,seed+100),tol=Math.max(.008,4*Math.sqrt(p*(1-p)/q));return{pass:Math.abs(actual-p)<=tol,detail:'Observed '+(actual*100).toFixed(2)+'%; predicted '+(p*100).toFixed(2)+'%; tolerance '+(tol*100).toFixed(2)+' pp'}})
 check('Cuckoo rollback',()=>{let c=new Cuckoo(64,seed),accepted=[],fail=0;for(let i=0;i<200;i++){let s='key:'+i;if(c.add(s))accepted.push(s);else fail++}return{pass:fail>0&&accepted.every(s=>c.has(s)),detail:fail+' failed insertions; '+accepted.length+' accepted keys checked'}})
 return rows;
}
