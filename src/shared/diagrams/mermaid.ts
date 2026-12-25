import { Graph, layout } from "@dagrejs/dagre";

export type Shape = "box" | "round" | "pill" | "circle" | "diamond";
type Node = { id:string; text:string; shape:Shape; width:number; height:number; };
type Edge = { from:string; to:string; label:string; arrow:boolean; dashed:boolean };
const delimiters: Record<Shape,[string,string]> = {
  box:["[","]"], pill:["([","])"], circle:["((","))"], diamond:["{","}"], round:["(",")"],
};
const palette = [
  ["#e5dcff","#8864de"],["#d9ecff","#5596dc"],["#c7f5e1","#23a482"],
  ["#ffebc8","#e8a03e"],["#ffdce6","#df6a92"],["#d9eff7","#459bb1"],
];
const decode = (s:string) => s.trim().replace(/^"|"$/g,"").replace(/<br\s*\/?>/gi,"\n")
  .replace(/#(34|35|59|60|62|124);/g,(_,code)=>String.fromCharCode(+code));
const encode = (s:string) => s.replace(/[#"<>|;]/g,c=>"#"+c.charCodeAt(0)+";").replace(/\r?\n/g,"<br/>");
export const example = 'flowchart LR\n  A([Request]) --> B{Approved?}\n  B -->|Yes| C[Publish]\n  B -->|No| D[Revise]';

function size(id:string,text:string,shape:Shape):Node {
  const width = Math.max(120, ...text.split("\n").map(s => 40 + [...s].length*9));
  const height = 38 + text.split("\n").length * 20;
  if (shape==="circle") return {id,text,shape,width,height:width};
  return {id,text,shape,width:shape==="diamond"?width*1.4:width,height:shape==="diamond"?height*1.7:height};
}

// Parse a bounded, data-only subset. Never execute directives, HTML or link actions.
export function parseFlow(source:string) {
  if (source.length > 30000) throw Error("Use at most 30,000 characters.");
  const lines = source.replace(/^\s*```mermaid\s*|\s*```\s*$/gi,"")
    .split(/\r?\n|(?<!#\d{2})(?<!#\d{3});/).map(s=>s.trim()).filter(s=>s && !s.startsWith("%%"));
  const direction = lines.shift()?.match(/^(?:graph|flowchart)\s+(TD|TB|BT|LR|RL)$/i)?.[1].toUpperCase();
  if (!direction) throw Error("Start with flowchart TD or graph LR. Only flowcharts are supported.");
  const nodes = new Map<string,Node>(), edges:Edge[]=[];
  for (const line of lines) {
    let rest = line;
    const fail = () => new Error("Unsupported flowchart syntax near “"+rest.slice(0,48)+"”.");
    function node() {
      const id = rest.match(/^[\w]+(?:-[\w]+)*/)?.[0];
      if (!id || id.length > 75) throw fail();
      rest = rest.slice(id.length).trimStart();
      const kind = (["pill","circle","diamond","box","round"] as Shape[]).find(k=>rest.startsWith(delimiters[k][0]));
      if (kind) {
        const [start,end] = delimiters[kind];
        rest = rest.slice(start.length);
        const stop = rest.startsWith('"') ? rest.indexOf('"'+end,1) : rest.indexOf(end);
        if (stop < 0) throw fail();
        const len = stop + Number(rest.startsWith('"'));
        const text = decode(rest.slice(0,len));
        if (text.length>160) throw Error("Shorten labels to 160 characters or less.");
        nodes.set(id,size(id,text,kind));
        rest=rest.slice(len+end.length).trimStart();
      } else if (!nodes.has(id)) nodes.set(id,size(id,id,"box"));
      if (nodes.size>150) throw Error("Use up to 150 nodes.");
      return id;
    }
    let from = node();
    while (rest) {
      const token = rest.match(/^(-->|---|-\.->|==>)\s*(?:\|([^|]*)\|)?/) ?? rest.match(/^(--)\s+(.+?)\s+-->/);
      if (!token) throw fail();
      rest=rest.slice(token[0].length).trimStart();
      const to=node();
      if (to===from) throw Error("Self-loops need a separate intermediate node.");
      if (edges.length>=250 || token[2]?.length>160) throw Error("Use up to 250 links and short labels.");
      edges.push({from,to,label:decode(token[2]||""),arrow:token[1]!=="---",dashed:token[1]==="-.->"});
      from=to;
    }
  }
  if (!nodes.size) throw Error("Add at least one node.");
  return {direction,nodes:[...nodes.values()],edges};
}

export function block(id:string,text:string,x:number,y:number,w:number,h:number,index:number,shape:Shape="round") {
  const [fill,stroke]=palette[index%palette.length];
  const radius=shape==="pill"?h/2:shape==="box"?0:12;
  const style={nodeId:id,left:x,top:y,fill,stroke,strokeWidth:2};
  const item = shape==="circle" ? {...style,type:"circle",radius:w/2} : shape==="diamond"
    ? {...style,type:"polygon",points:[{x:0,y:h/2},{x:w/2,y:0},{x:w,y:h/2},{x:w/2,y:h}]}
    : {...style,type:"rect",width:w,height:h,rx:radius,ry:radius};
  return [item,{type:"itext",labelFor:id,text,fontSize:16,fontFamily:"Arial",textAlign:"center",fill:"#30294f"}];
}

export function flowProject(source:string) {
  const {direction,nodes,edges}=parseFlow(source);
  const graph = new Graph().setGraph({rankdir:direction==="TD"?"TB":direction,nodesep:50,ranksep:98});
  const key=(id:string)=>"node_"+id;
  for (const n of nodes) graph.setNode(key(n.id),{width:n.width,height:n.height});
  for (const edge of edges) graph.setEdge(key(edge.from),key(edge.to),{});
  layout(graph);
  const objects:Record<string,unknown>[]=[];
  for (const [i,e] of edges.entries()) {
    const nodeId="link_"+i;
    const center=(name:string) => {
      const id=key(name), {x,y}=graph.node(id);
      return {id,x,y};
    };
    objects.push({type:"path",nodeId,path:"M 0 0 L 1 1",stroke:"#8879b7",strokeWidth:2,
      fill:"transparent",strokeDashArray:e.dashed?[7,5]:null,
      connection:{start:center(e.from),end:center(e.to),arrow:e.arrow,route:"straight"}});
    if (e.label) objects.push({type:"itext",labelFor:nodeId,text:e.label,fontFamily:"Arial",fontSize:14,fill:"#000000",backgroundColor:"#ffffff"});
  }
  nodes.forEach((n,i)=>{
    const id=key(n.id), {x,y}=graph.node(id);
    objects.push(...block(id,n.text,x-n.width/2,y-n.height/2,n.width,n.height,i,n.shape));
  });
  return JSON.stringify({objects});
}

type Raw = { type:string; nodeId?:string; labelFor?:string; text?:string; width?:number; height?:number;
  rx?:number; left?:number; top?:number; points?:unknown[]; strokeDashArray?:number[];
  connection?:{start:{id?:string};end:{id?:string};arrow:boolean} };

export function toMermaid(objects:Raw[]) {
  const nodes=objects.filter(o=>!o.labelFor && !o.connection && /^(rect|polygon|triangle|circle|i-?text|textbox|text)$/i.test(o.type));
  if (!nodes.length) throw Error("Select at least one shape or text node to export a flowchart.");
  const labels=new Map(objects.filter(o=>o.labelFor).map(o=>[o.labelFor,o.text]));
  const ids=new Map<string,string>();
  const lines = nodes.map((o,i)=>{
    const id="N"+(i+1);
    if (o.nodeId) ids.set(o.nodeId,id);
    const kind:Shape = /^circle$/i.test(o.type)?"circle":o.points?.length===4?"diamond":
      o.rx && o.rx>0 ? (o.height && o.rx>=o.height/2?"pill":"round"):"box";
    const [a,b]=delimiters[kind];
    const label=labels.get(o.nodeId) || o.text || o.type;
    return '  '+id+a+'"'+encode(label)+'"'+b;
  });
  const center=new Map(nodes.map(o=>[o.nodeId,{x:(o.left||0)+(o.width||0)/2,y:(o.top||0)+(o.height||0)/2}]));
  let dx=0, dy=0, omitted=objects.filter(o=>!o.connection && !o.labelFor && !nodes.includes(o)).length;
  for (const o of objects) {
    const edge=o.connection;
    if (!edge) continue;
    const a=edge.start.id && ids.get(edge.start.id),b=edge.end.id && ids.get(edge.end.id);
    const p=center.get(edge.start.id), q=center.get(edge.end.id);
    if (!a || !b || !p || !q) { omitted++; continue; }
    dx+=q.x-p.x; dy+=q.y-p.y;
    const label=labels.get(o.nodeId);
    const arrow=edge.arrow?(o.strokeDashArray?"-.->":"-->"):"---";
    lines.push("  "+a+" "+arrow+(label?'|"'+encode(label)+'"|':"")+" "+b);
  }
  const direction=Math.abs(dy)>Math.abs(dx)?(dy<0?"BT":"TD"):(dx<0?"RL":"LR");
  return {code:["flowchart "+direction,...lines].join("\n"),omitted};
}
