// A small example board, drawn entirely in SVG so it scales with the panel.
export function WorkspaceArt(){
  return <aside className="auth-art" aria-hidden="true">
    <svg viewBox="0 0 520 420" fill="none">
      <defs>
        <marker id="tip" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto">
          <path d="M1 1 7 4 1 7" stroke="var(--brand)" strokeWidth="1.6" strokeLinecap="round"/>
        </marker>
      </defs>
      <g stroke="var(--brand)" strokeWidth="2.6" markerEnd="url(#tip)">
        <path d="M164 114v45q0 17 17 17h52"/>
        <path d="M313 231v67q0 15-15 15h-94"/>
        <path d="M389 176h53q16 0 16-16v-60q0-18-18-18H248"/>
      </g>
      <g strokeWidth="2.2">
        <rect x="87" y="50" width="154" height="64" fill="#fff0bf" stroke="#c88625" rx="32"/>
        <path d="M313 116 392 176 313 236 234 176Z" fill="#d1f3e8" stroke="#2d917a" strokeLinejoin="round"/>
        <rect x="52" y="279" width="151" height="68" fill="#7450e7" stroke="#5230bf" rx="13"/>
        <rect x="43" y="270" width="169" height="86" stroke="#8057eb" strokeWidth="1.5"/>
        {[43,212].map(x=>[270,356].map(y=><rect key={x+"-"+y} x={x-4} y={y-4} width="8" height="8" fill="white" stroke="#8057eb"/>))}
      </g>
      <g fontSize="21" fontWeight="600" textAnchor="middle" fill="#302951">
        <text x="164" y="89">Idea</text><text x="313" y="183">Ready?</text><text x="127" y="320" fill="white">Launch</text>
        <g fontSize="15" fontWeight="500" fill="var(--ink)"><text x="437" y="129">No</text><text x="338" y="275">Yes</text></g>
      </g>
      <g stroke="#8057eb" strokeWidth="3" strokeLinecap="round"><path d="m72 42-9-15m-2 30-18-7m49-17 1-16"/></g>
      {[[173,327,"You","#6241d4"],[340,119,"Maya","#197763"]].map(([x,y,text,color])=>
        <g key={text} transform={"translate("+x+" "+y+")"}>
          <path d="m0 0 12 35 6-16 16-6Z" stroke="white" strokeWidth="2" strokeLinejoin="round" fill={String(color)}/>
          <rect x="22" y="25" width="68" height="30" rx="8" fill={String(color)}/>
          <text x="56" y="45" fill="white" fontSize="14" fontWeight="600" textAnchor="middle">{text}</text>
        </g>)}
    </svg>
    <h2>Think it through together.</h2>
    <p>Sketch a flowchart, share a board, and see your team’s edits as they happen.</p>
  </aside>;
}
