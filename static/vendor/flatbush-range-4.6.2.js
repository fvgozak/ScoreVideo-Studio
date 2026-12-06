/* Flatbush 4.6.2 range-search adaptation for ScoreMotion.
 * Upstream: https://github.com/mourner/flatbush/blob/v4.6.2/index.js
 * ISC License; see flatbush-LICENSE.txt. Copyright (c) 2022, Vladimir Agafonkin.
 * Retains the Hilbert-packed R-tree and inclusive bbox search. Adaptation:
 * range queries only; no serialized format, kNN, FlatQueue, or shared buffers;
 * ordinary stable JS sort instead of upstream partial quicksort; private global.
 */
(function(root){'use strict';
 function hilbert(x,y){
    let a=x^y,b=0xFFFF^a,c=0xFFFF^(x|y),d=x&(y^0xFFFF);
    let A=a|(b>>1),B=(a>>1)^a,C=c^((c>>1)^(b&(d>>1))),D=d^((a&(c>>1))^(d>>1));
    a=(A&(A>>2))^(B&(B>>2));b=(A&(B>>2))^(B&((A^B)>>2));
    c=C^((A&(C>>2))^(B&(D>>2)));d=D^((B&(C>>2))^((A^B)&(D>>2)));
    A=(a&(a>>4))^(b&(b>>4));B=(a&(b>>4))^(b&((a^b)>>4));
    C=c^((a&(c>>4))^(b&(d>>4)));D=d^((b&(c>>4))^((a^b)&(d>>4)));
    c=C^((A&(C>>8))^(B&(D>>8)));d=D^((B&(C>>8))^((A^B)&(D>>8)));
    c^=c>>1;d^=d>>1;a=x^y;b=d|(0xFFFF^(a|c));
    a=(a|(a<<8))&0x00FF00FF;a=(a|(a<<4))&0x0F0F0F0F;a=(a|(a<<2))&0x33333333;a=(a|(a<<1))&0x55555555;
    b=(b|(b<<8))&0x00FF00FF;b=(b|(b<<4))&0x0F0F0F0F;b=(b|(b<<2))&0x33333333;b=(b|(b<<1))&0x55555555;
    return (((b<<1)|a)>>>0)-0x80000000;
 }
 class FlatbushRange {
   constructor(numItems,nodeSize=16){
     if(!Number.isInteger(numItems)||numItems<=0||numItems>200000||!Number.isInteger(nodeSize)||nodeSize<2||nodeSize>256)throw Error('Invalid spatial index size');
     this.numItems=numItems;this.nodeSize=nodeSize;this._pos=0;this.ready=false;
     let n=numItems,total=n;this._levelBounds=[n*4];
     do{n=Math.ceil(n/nodeSize);total+=n;this._levelBounds.push(total*4);}while(n!==1);
     this._boxes=new Float64Array(total*4);this._indices=new Uint32Array(total);
     this.minX=this.minY=Infinity;this.maxX=this.maxY=-Infinity;
   }
   add(x0,y0,x1=x0,y1=y0){
     if(this.ready||this._pos>=this.numItems*4||![x0,y0,x1,y1].every(Number.isFinite)||x0>x1||y0>y1)throw Error('Invalid spatial bounds');
     const p=this._pos,i=p/4;this._indices[i]=i;this._boxes.set([x0,y0,x1,y1],p);this._pos+=4;
     this.minX=Math.min(this.minX,x0);this.minY=Math.min(this.minY,y0);this.maxX=Math.max(this.maxX,x1);this.maxY=Math.max(this.maxY,y1);return i;
   }
   finish(){
     if(this.ready||this._pos!==this.numItems*4)throw Error('Incomplete spatial index');
     const {numItems:n,nodeSize, _boxes:boxes,_indices:ids,_levelBounds:levels}=this;
     if(n>nodeSize){const sx=65535/(this.maxX-this.minX||1),sy=65535/(this.maxY-this.minY||1),keys=new Int32Array(n);
       for(let i=0;i<n;i++){const j=i*4;keys[i]=hilbert((sx*((boxes[j]+boxes[j+2])/2-this.minX))|0,(sy*((boxes[j+1]+boxes[j+3])/2-this.minY))|0);}
       const sorted=Array.from({length:n},(_,i)=>i).sort((a,b)=>keys[a]-keys[b]);const original=boxes.slice(0,n*4);
       for(let i=0;i<n;i++){const j=sorted[i];boxes.set(original.subarray(j*4,j*4+4),i*4);ids[i]=j;}
     }
     let pos=n*4,read=0;
     for(let level=0;level<levels.length-1;level++)while(read<levels[level]){
       const start=read;let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
       for(let j=0;j<nodeSize&&read<levels[level];j++,read+=4){x0=Math.min(x0,boxes[read]);y0=Math.min(y0,boxes[read+1]);x1=Math.max(x1,boxes[read+2]);y1=Math.max(y1,boxes[read+3]);}
       ids[pos/4]=start;boxes.set([x0,y0,x1,y1],pos);pos+=4;
     }
     this._pos=pos;this.ready=true;
   }
   search(x0,y0,x1,y1){
     if(!this.ready||![x0,y0,x1,y1].every(Number.isFinite)||x0>x1||y0>y1)throw Error('Invalid spatial query');
     const {_boxes:b,_indices:ids,_levelBounds:levels,nodeSize,numItems}=this,out=[],queue=[b.length-4,levels.length-1];
     while(queue.length){const level=queue.pop(),start=queue.pop(),end=Math.min(start+nodeSize*4,levels[level]);
       for(let j=start;j<end;j+=4){if(x1<b[j]||y1<b[j+1]||x0>b[j+2]||y0>b[j+3])continue;
         const id=ids[j/4];if(j>=numItems*4)queue.push(id,level-1);else out.push(id);}
     }return out;
   }
 }
 root.ScoreMotionFlatbushRange=FlatbushRange;
})(typeof window!=='undefined'?window:globalThis);
