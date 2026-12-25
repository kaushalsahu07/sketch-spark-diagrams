import {test} from "node:test";
import assert from "node:assert/strict";
import {Rect,Path,setEnv} from "fabric";
import {Editor} from "../src/features/editor/lib/editor.ts";
import {connectedDiagram,freeCenter} from "../src/features/editor/lib/diagram.ts";
import {flowProject,example} from "../src/shared/diagrams/mermaid.ts";
import {bounds,refreshConnections} from "../src/features/editor/lib/geometry.ts";

test("center respects pan and skips multiple adjacent obstacles with clearance",()=>{
  const size={width:200,height:80};
  const preferred={x:-40,y:150};
  assert.deepEqual(freeCenter(preferred,size,[]),preferred);
  const obstacles=[{left:-130,top:95,width:190,height:110},{left:-70,top:210,width:60,height:200}];
  const center=freeCenter(preferred,size,obstacles);
  assert.deepEqual(center,{x:-40,y:15});
});

test("selecting a single step includes its complete diagram and owned labels only",()=>{
  const a=new Rect({nodeId:"a"}), b=new Rect({nodeId:"b"}), c=new Rect({nodeId:"c"});
  const edge=new Path("M 0 0 L 10 0",{nodeId:"ab",connection:{start:{id:"a"},end:{id:"b"}}});
  const label=new Rect({labelFor:"ab"}), title=new Rect({labelFor:"b"});
  const diagram=[a,b,edge,label,title];
  for(const selected of [a,b,edge]) assert.deepEqual(connectedDiagram([...diagram,c],[selected]),diagram);
  assert.deepEqual(connectedDiagram([...diagram,c],[]),[]);
});

test("center placement and replacement keep a second editable diagram intact",()=>{
  const context={measureText:text=>({width:200*text.length})};
  setEnv({document:{createElement:()=>({getContext:()=>context})},window:{devicePixelRatio:1}});
  const editor=Object.create(Editor.prototype);
  const objects=[];
  let commits=0;
  editor.canvas={
    width:1000,height:700,getObjects:()=>objects,discardActiveObject(){},requestRenderAll(){},
    setViewportTransform(){},add(...items){objects.push(...items);},
    remove(...items){for(const o of items) objects.splice(objects.indexOf(o),1);}
  };
  editor.view={scene:{left:-500,top:-350,width:1000,height:700},get content(){return bounds(objects.map(o=>o.getBoundingRect()));}};
  editor.history={commit(){commits++;}};
  editor.update=()=>{};
  editor.sync=()=>refreshConnections(objects);
  editor.insert(flowProject(example),"center");
  const original=[...objects];
  const area=items=>bounds(items.map(o=>o.getBoundingRect()));
  const first=area(original);
  assert.ok(Math.abs(first.left+first.width/2)<.01);
  editor.insert(flowProject(example),"center");
  const copy=objects.filter(o=>!original.includes(o));
  const second=area(copy);
  const separate=(a,b)=>a.left+a.width<=b.left||b.left+b.width<=a.left||
    a.top+a.height<=b.top||b.top+b.height<=a.top;
  assert.ok(separate(first,second));
  const before=JSON.stringify(copy.map(o=>o.toObject()));
  const selected=connectedDiagram(objects,[original[0]]);
  assert.equal(selected.length,original.length);
  editor.insert(flowProject("graph TD; A[Start] --> B[Done]"),"center",selected);
  assert.equal(commits,3);
  assert.ok(original.every(o=>!objects.includes(o)));
  assert.ok(copy.every(o=>objects.includes(o)));
  assert.equal(JSON.stringify(copy.map(o=>o.toObject())),before);
  assert.ok(separate(second,area(objects.filter(o=>!copy.includes(o)))));
});
