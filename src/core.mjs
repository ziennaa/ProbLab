// Deterministic seeded hashing, packed bits and exact oracle kept separately.
export function hash(s,seed=42){let h=seed>>>0;for(let i=0;i<s.length;i++){h=Math.imul(h^s.charCodeAt(i),16777619);h^=h>>>13}h=Math.imul(h^h>>>16,0x85ebca6b);h=Math.imul(h^h>>>13,0xc2b2ae35);return (h^h>>>16)>>>0}
export function rng(seed){let a=seed>>>0;return ()=>{a+=0x6D2B79F5;let t=Math.imul(a^a>>>15,1|a);t^=t+Math.imul(t^t>>>7,61|t);return ((t^t>>>14)>>>0)/4294967296}}
export class Bloom{
 constructor(m=256,k=4,seed=42){this.m=m;this.k=k;this.seed=seed;this.bits=new Uint8Array(Math.ceil(m/8))}
 positions(s){return Array.from({length:this.k},(_,i)=>hash(s, (this.seed+Math.imul(i+1,0x9e3779b9))>>>0)%this.m)}
 get(i){return (this.bits[i>>3]>>(i&7))&1}
 set(i){this.bits[i>>3]|=1<<(i&7)}
 add(s){let p=this.positions(s);p.forEach(i=>this.set(i));return p}
 has(s){return this.positions(s).every(i=>this.get(i))}
 merge(b){if(this.m!==b.m||this.k!==b.k||this.seed!==b.seed)throw Error('Incompatible filters');for(let i=0;i<this.bits.length;i++)this.bits[i]|=b.bits[i]}
 clone(){let b=new Bloom(this.m,this.k,this.seed);b.bits.set(this.bits);return b}
 occupancy(){let n=0;for(let i=0;i<this.m;i++)n+=this.get(i);return n/this.m}
 get bytes(){return this.bits.byteLength}
}
export const theory=(m,k,n)=>(1-Math.exp(-k*n/m))**k;
export function delta(source,target){let changed=[];for(let i=0;i<source.m;i++)if(source.get(i)&&!target.get(i))changed.push(i);return changed}
export function sync(source,target,mode='full'){let start=performance.now(),bytes=source.bytes;if(mode==='delta'){let d=delta(source,target);bytes=d.length*Math.ceil(Math.ceil(Math.log2(source.m))/8);d.forEach(i=>target.set(i))}else target.merge(source);return {bytes,ms:performance.now()-start}}
export class Cuckoo{
 constructor(bytes=256,seed=42){this.seed=seed;this.n=2**Math.floor(Math.log2(Math.max(2,Math.floor(bytes/4))));this.slots=new Uint8Array(this.n*4);this.trace=[]}
 fp(s){return hash(s,this.seed+17)%255+1}
 alt(i,f){return i^(hash(String(f),this.seed+19)&(this.n-1))}
 loc(s){let f=this.fp(s),i=hash(s,this.seed)&(this.n-1);return [f,i,this.alt(i,f)]}
 has(s){let [f,a,b]=this.loc(s);return [a,b].some(i=>this.slots.subarray(i*4,i*4+4).includes(f))}
 add(s){let [f,a,b]=this.loc(s);this.trace=[];let backup=this.slots.slice();for(let i of [a,b])for(let j=0;j<4;j++)if(!this.slots[i*4+j]){this.slots[i*4+j]=f;this.trace.push('Placed fingerprint '+f+' in bucket '+i);return true}
 let i=a;for(let t=0;t<128;t++){let j=i*4+(hash(s+':'+t,this.seed)%4);let old=this.slots[j];this.slots[j]=f;this.trace.push('Evicted '+old+' from bucket '+i);f=old;i=this.alt(i,f);for(let z=0;z<4;z++)if(!this.slots[i*4+z]){this.slots[i*4+z]=f;this.trace.push('Relocated to bucket '+i);return true}}this.slots.set(backup);this.trace.push('Insertion failed; rolled back');return false}
 delete(s){let [f,a,b]=this.loc(s);for(let i of [a,b])for(let j=0;j<4;j++)if(this.slots[i*4+j]===f){this.slots[i*4+j]=0;return true}return false}
 get bytes(){return this.slots.byteLength}
}
export function probe(filter,oracle,q=2000,seed=123){let r=rng(seed),fp=0;for(let i=0;i<q;i++){let s='absent:'+i+':'+r();if(filter.has(s)&&!oracle.has(s))fp++}return fp/q}
export function dataset(server,n,overlap,seed){let common=Math.round(n*overlap);return Array.from({length:n},(_,i)=>i<common?'shared:'+seed+':'+i:'node:'+seed+':'+server+':'+i)}
// Capacity-aware design: immutable owner+generation IDs; each server writes its own shards.
export function experiment({servers=4,n=100,m=1024,k=4,overlap=.2,seed=42,queries=2000,capacity=100,mode='full'}){
 let union=new Bloom(m,k,seed),exact=new Set(),rows=[],bytes=0,time=0,shards=[];
 for(let i=0;i<servers;i++){let data=dataset(i,n,overlap,seed),local=new Bloom(m,k,seed);data.forEach(s=>local.add(s));let before=probe(local,new Set(data),queries,seed+i);data.forEach(s=>exact.add(s));let t=performance.now();
 if(mode==='growth'){for(let j=0;j<data.length;j+=capacity){let f=new Bloom(m,k,seed);data.slice(j,j+capacity).forEach(s=>f.add(s));shards.push(f);bytes+=f.bytes+8}}else{let result=sync(local,union,mode);bytes+=result.bytes}time+=performance.now()-t;
 let filter=mode==='growth'?{has:s=>shards.some(f=>f.has(s))}:union;let start=performance.now(),observed=probe(filter,exact,queries,seed+99);let lookup=(performance.now()-start)/queries;let predicted=mode==='growth'?null:theory(m,k,exact.size);
 rows.push({servers:i+1,distinct:exact.size,before,observed,predicted,occupancy:mode==='growth'?shards.reduce((a,f)=>a+f.occupancy(),0)/shards.length:union.occupancy(),bytes,memory:mode==='growth'?shards.length*union.bytes:union.bytes,ms:time,lookup})}
 return rows
}
