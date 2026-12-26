import { FabricText, Group, IText, Rect } from "fabric";
import type {AlignTo} from "../lib/selection";
import {useState} from "react";
import { X, Trash2, Copy, Lock, Unlock, BringToFront, SendToBack, Group as GroupIcon, Ungroup,
  AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  Bold, Italic, AlignLeft, AlignCenter, AlignRight, Ban, Check, Palette } from "lucide-react";
import type { Editor } from "../lib/editor";
import { textItem, fillable } from "../lib/tools";
import { Action } from "./Toolbar";

const palette = ["#25273b","#7454ef","#2674ee","#13a57a","#ee9a24","#e54b65"];
function Paint({label, value, change}: {label:string; value:unknown; change:(s:string)=>void}) {
  const colors = label === "Fill" ? ["transparent","#e8e2ff","#dbeaff","#c9f4e3","#ffedc6","#ffdae2"] : palette;
  return <div><div className="ed-caption">{label}</div><div className="ed-swatches">
    {colors.map(c => <button key={c} aria-label={c === "transparent" ? "No fill" : label+" "+c} title={c === "transparent" ? "No fill" : c} aria-pressed={value===c}
      style={{backgroundColor:c}} onClick={() => change(c)}>
      {c === "transparent" ? <Ban size={16}/> : c === value && <Check size={14} color={label==="Fill" ? "#303045":"white"}/>}
    </button>)}
    <label title="Custom color"><Palette size={13} aria-hidden="true"/><input aria-label={"Custom "+label} type="color" value={typeof value==="string" && /^#[a-f0-9]{6}$/i.test(value) ? value : "#7454ef"}
      onChange={e => change(e.target.value)}/></label>
  </div></div>;
}

export function Properties({ed}: {ed:Editor}) {
  const [reference,setReference]=useState<AlignTo>("selection");
  const [gap,setGap]=useState("");
  const items = ed.selected, first = items[0], one = ed.single;
  const text = first ? items.every(textItem) : ed.tool==="text";
  const shape = first ? items.some(fillable) : !ed.linking && !["draw","text"].includes(ed.tool);
  const link = one?.connection;
  const locked = items.some(o => o.locked);
  const group = one instanceof Group;
  const multiple = items.length > 1;
  const label = one && ed.items.find(o => o.labelFor && o.labelFor === one.nodeId);
  const name = multiple ? items.length + " selected" : link ? "Connector" : text ? "Text" : group ? "Group" :
    first?.type === "rect" ? "Rectangle" : first?.type ?? (ed.tool==="select" ? "Drawing style" : ed.tool);
  const stroke = first ? (textItem(first) ? first.fill : first.stroke) : ed.paint;
  const font = first instanceof FabricText ? first : undefined;
  const weight = first?.strokeWidth ?? ed.weight;
  const textStyle = (props: Partial<FabricText>) => ed.style(o => { if (textItem(o)) o.set(props); });
  return <section className={"ed-panel ed-float " + (ed.layers?"":ed.panelPosition)} aria-label="Properties">
    <div className="ed-row"><strong className="capitalize">{name}</strong>
      <Action label="Hide properties" icon={X} onClick={() => {ed.panel=false; ed.update();}}/></div>
    {!locked && <>
      {!group && <Paint label={text?"Text color":"Stroke"} value={stroke==="#e5e9fa"?"#25273b":stroke} change={color => {
        ed.color = color;
        ed.style(o => o.set(textItem(o) ? "fill" : "stroke", ed.paint));
      }}/>}
      {shape && <Paint label="Fill" value={items.find(fillable)?.fill ?? ed.fill} change={color => {
        ed.fill = color;
        ed.style(o => { if (fillable(o)) o.set("fill",color); });
      }}/>}
      {!group && !text && <>
        <div className="ed-row"><span className="ed-caption">Stroke width</span><span>{weight} px</span></div>
        <div className="ed-segments">{[1,2,4,6].map(w => <Action key={w} label={"Stroke "+w+" px"} active={w===weight}
          onClick={() => { ed.weight=w; ed.style(o => {if (!textItem(o)) o.set("strokeWidth",w);}); }}>
          <span style={{height:w,width:23,background:"currentColor",borderRadius:5}}/></Action>)}
          <Action label="Dashed stroke" active={first ? !!first.strokeDashArray : ed.dash} onClick={() => {
            ed.dash = !(first ? first.strokeDashArray : ed.dash);
            ed.style(o => { if (!textItem(o)) o.set("strokeDashArray", ed.dash ? [8,6] : null); });
          }}><span className="w-6 border-t-2 border-dashed border-current"/></Action>
        </div>
      </>}
      {(one instanceof Rect || !first && ed.tool==="rectangle") && <label className="ed-row">Corners
        <input aria-label="Corner radius" type="range" min={0} max={48} value={one instanceof Rect ? one.rx : ed.radius}
          onChange={e => { ed.radius=+e.target.value; ed.style(o => o.set({rx:ed.radius,ry:ed.radius})); }}/>
      </label>}
      {text && <>
        <div className="ed-row">
          <select aria-label="Typeface" value={font?.fontFamily ?? ed.font} onChange={e => {ed.font=e.target.value; textStyle({fontFamily:ed.font});}}>
            {["Arial","Georgia","Courier New","Times New Roman","Verdana"].map(f => <option key={f}>{f}</option>)}
          </select>
          <select aria-label="Font size" value={font?.fontSize ?? ed.fontSize} onChange={e => {ed.fontSize=+e.target.value; textStyle({fontSize:ed.fontSize});}}>
            {[...new Set([12,14,16,18,20,22,24,28,32,40,48,64,80,font?.fontSize ?? ed.fontSize])].sort((a,b) => a-b).map(n => <option key={n}>{n}</option>)}
          </select>
        </div>
        {font && <div className="ed-segments">
          <Action label="Bold" icon={Bold} active={font.fontWeight==="bold"} onClick={() => textStyle({fontWeight:font.fontWeight==="bold"?"normal":"bold"})}/>
          <Action label="Italic" icon={Italic} active={font.fontStyle==="italic"} onClick={() => textStyle({fontStyle:font.fontStyle==="italic"?"normal":"italic"})}/>
          {[AlignLeft,AlignCenter,AlignRight].map((icon,i) => <Action key={i} label={"Align "+["left","center","right"][i]} icon={icon}
            active={font.textAlign===["left","center","right"][i]} onClick={() => textStyle({textAlign:(["left","center","right"] as const)[i]})}/>)}
        </div>}
      </>}
      {(ed.linking || link) && <>
        <div className="ed-caption">Routing</div>
        <div className="ed-segments">{(["straight","elbow","curve"] as const).map(r => <Action key={r} label={r}
          active={(link?.route ?? ed.route)===r} onClick={() => {
            ed.route = r;
            if (link) link.route = r;
            ed.finish();
          }}>{r}</Action>)}</div>
        {link && <>
          <div>Drag + to add a bend. Double-click a diamond to remove it.</div>
          {!!link.bends?.length && <div className="ed-row">
            <span>{link.bends.length} {link.bends.length===1?"bend":"bends"}</span>
            <Action label="Reset path" onClick={()=>ed.resetBend()}>Reset path</Action>
          </div>}
          <label className="ed-row">Arrowhead<input type="checkbox" checked={link.arrow} onChange={() => {link.arrow=!link.arrow; ed.finish();}}/></label>

        </>}
      </>}
      {(link || one && fillable(one)) && <input aria-label={link ? "Connector label" : "Shape label"} placeholder="Add a label" maxLength={80}
        value={label instanceof IText ? label.text : ""} onChange={e => ed.label(e.target.value)}/>}
      {first && <label className="ed-row">Opacity
        <input aria-label="Opacity" type="range" min={5} max={100} value={Math.round(first.opacity*100)}
          onChange={e => ed.style(o => o.set("opacity",+e.target.value/100))}/>{Math.round(first.opacity*100)}%
      </label>}
      {multiple && <label className="ed-row">Align to
        <select value={reference} onChange={e=>setReference(e.target.value as AlignTo)}>
          <option value="selection">Selection</option>
          <option value="backmost">Back layer</option>
          <option value="viewport">Visible canvas</option>
        </select>
      </label>}
      {multiple && <div className="ed-segments">
        {[AlignStartVertical,AlignCenterVertical,AlignEndVertical,AlignStartHorizontal,AlignCenterHorizontal,AlignEndHorizontal].map((icon,i) =>
          <Action key={i} label={"Align "+["left","horizontal centers","right","top","vertical centers","bottom"][i]} icon={icon}
            onClick={() => ed.align(i<3?"x":"y",(i%3)/2,reference)}/>)}
      </div>}
      {items.length>=3 && <div className="space-y-2">
        <label className="ed-row">Gap (px)
          <input aria-label="Distribution gap" type="number" className="w-24 rounded-lg border bg-transparent p-1.5"
            placeholder="Auto" min="0" max="10000" value={gap} onChange={e=>setGap(e.target.value)}/>
        </label>
        <div className="ed-segments">
          {(["x","y"] as const).map(axis=><Action key={axis}
            label={axis==="x"?"Distribute horizontally":"Distribute vertically"}
            disabled={+gap<0||+gap>10000} onClick={()=>ed.distribute(axis,gap===""?undefined:+gap)}>
            {axis==="x"?"Horizontal":"Vertical"}</Action>)}
        </div>
      </div>}
    </>}
    {first && <div className="ed-actions">
      <Action label={locked?"Unlock":"Lock"} icon={locked?Unlock:Lock} onClick={() => ed.toggleLock()}/>
      {!locked && <>
        <Action label="Duplicate" icon={Copy} onClick={() => ed.duplicate()}/>
        {(group || multiple && !items.some(o => o instanceof Group)) && <Action label={group?"Ungroup":"Group"} icon={group?Ungroup:GroupIcon} onClick={() => ed.group()}/>}
        <Action label="Bring to front" icon={BringToFront} onClick={() => ed.layer(true)}/>
        <Action label="Send to back" icon={SendToBack} onClick={() => ed.layer(false)}/>
        <Action label="Delete selection" icon={Trash2} className="ed-danger" onClick={() => ed.remove()}/>
      </>}
    </div>}
  </section>;
}
