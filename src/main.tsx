import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import {cloudEnabled} from './cloud/api'
import {CloudLogin} from './cloud/CloudLogin'

createRoot(document.getElementById("root")!).render(cloudEnabled?<CloudLogin><App/></CloudLogin>:<App/>);
