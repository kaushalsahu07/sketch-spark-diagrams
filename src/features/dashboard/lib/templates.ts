import { block, example, flowProject } from "../../../shared/diagrams/mermaid.ts";

const flow = (name:string, category:string, code:string) => ({name,category,data:flowProject(code)});
function cards(name:string, category:string, columns:string[][], matrix=false) {
  const objects:Record<string,unknown>[]=[];
  columns.forEach(([heading,...notes],col)=>{
    const x=matrix ? col%2*268 : col*230, y=matrix ? Math.floor(col/2)*140 : 0;
    if (matrix) {
      objects.push(...block("area"+col,heading+"\n"+notes[0],x,y,252,126,col));
    } else {
      objects.push(...block("column"+col,heading,x,y,206,52,col));
      notes.forEach((text,row)=>{
        const [box,label]=block("card"+col+"_"+row,text,x,y+68+row*72,206,58,col);
        objects.push({...box,fill:"#fafaff",stroke:"#cdd2e4"},label);
      });
    }
  });
  return {name,category,data:JSON.stringify({objects})};
}

export const templates = [
  flow("Approval flow","Flowcharts",example),
  flow("Mind map","Brainstorming","graph LR; Topic((Big idea)) --- A[Audience]; Topic --- B[Goals]; Topic --- C[Resources]; A --- D[Users]; A --- E[Partners]; C --- F[Team]; C --- G[Budget]"),
  cards("Kanban board","Planning",[["To do","Write brief","Review designs","Plan testing"],["In progress","Build prototype","Interview users"],["Done","Collect ideas"]]),
  flow("Org chart","Business","graph TD; A(Team lead) --> B(Design); A --> C(Engineering); A --> D(Product); B --> E[Designer]; C --> F[Developer]; C --> G[QA]; D --> H[Analyst]"),
  cards("SWOT analysis","Business",[["Strengths","What works well?"],["Weaknesses","Where are the gaps?"],["Opportunities","What could we try?"],["Threats","What could go wrong?"]],true),
  flow("Web architecture","Engineering","flowchart LR; A([Client]) --> B[API gateway]; B --> C[Auth service]; B --> D[App server]; C --> E[Users]; D --> F[Cache]; D --> G[Database]"),
  flow("Sign-in journey","Flowcharts","flowchart TD; A([Sign in]) --> B{Valid login?}; B -->|Yes| C[Dashboard]; B -->|No| D[Retry]; D --> E[Reset password]"),
  cards("Team retrospective","Brainstorming",[["Start","Try a new practice","Ask for feedback"],["Stop","Remove a blocker"],["Continue","Share progress","Weekly demos"]]),
  cards("Product roadmap","Planning",[["Now","User research","Core features"],["Next","Beta release","Onboarding"],["Later","Mobile app","Integrations"]]),
  flow("Release pipeline","Engineering","graph LR; A[Commit] --> B[Build]; B --> C{Tests pass?}; C -->|Yes| D[Deploy]; C -->|No| E[Fix issues]; D --> F([Monitor])"),
  flow("Study guide","Learning","flowchart TD; A([Subject]) --- B[Concepts]; A --- C[Practice]; A --- D[Revision]; B --- E[Key terms]; C --- F[Examples]; D --- G[Flashcards]"),
  cards("Priority matrix","Planning",[["Do","Urgent and important"],["Schedule","Important, less urgent"],["Delegate","Urgent, less important"],["Drop","Low priority"]],true),
];
